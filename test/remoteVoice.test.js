const { test, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const EventEmitter = require('events');
const { PassThrough } = require('stream');
const { entersState } = require('@discordjs/voice');
const VoiceWorker = require('../src/cluster/VoiceWorker');
const RemoteVoice = require('../src/cluster/RemoteVoice');

const SECRET = 'test-secret';

/** Just enough of @discordjs/voice for the worker: records what it is asked to do. */
function fakeVoice() {
    const connections = [];
    const players = [];
    class FakeConnection extends EventEmitter {
        constructor(config) {
            super();
            this.config = config;
            this.state = { status: 'signalling' };
            this.ping = { ws: 11, udp: 22 };
            this.packets = [];
            this.adapter = config.adapterCreator({
                onVoiceServerUpdate: (d) => this.packets.push(['server', d]),
                onVoiceStateUpdate: (d) => this.packets.push(['state', d]),
                destroy: () => {}
            });
            this.adapter.sendPayload({ op: 4, d: { guild_id: config.guildId, channel_id: config.channelId } });
        }
        setStatus(status) {
            const old = this.state;
            this.state = { status };
            this.emit('stateChange', old, this.state);
        }
        subscribe(player) { this.player = player; }
        rejoin(config) { this.rejoined = config; return true; }
        destroy(adapterAvailable = true) {
            this.destroyedWithAdapter = adapterAvailable;
            if (adapterAvailable) this.adapter.sendPayload({ op: 4, d: { guild_id: this.config.guildId, channel_id: null } });
            this.setStatus('destroyed');
        }
    }
    class FakePlayer extends EventEmitter {
        constructor() { super(); this.state = { status: 'idle' }; this.commands = []; }
        setStatus(status) {
            const old = this.state;
            this.state = { status };
            this.emit('stateChange', old, this.state);
        }
        play(resource) { this.resource = resource; this.commands.push('play'); this.setStatus('buffering'); }
        stop() { this.commands.push('stop'); if (this.state.status === 'idle') return false; this.setStatus('idle'); return true; }
        pause() { this.commands.push('pause'); this.setStatus('paused'); return true; }
        unpause() { this.commands.push('unpause'); this.setStatus('playing'); return true; }
    }
    return {
        connections,
        players,
        joinVoiceChannel: (config) => { const c = new FakeConnection(config); connections.push(c); return c; },
        createAudioPlayer: () => { const p = new FakePlayer(); players.push(p); return p; },
        NoSubscriberBehavior: { Play: 'play' },
        AudioPlayerStatus: { Idle: 'idle', Playing: 'playing' }
    };
}

function fakeGuild(id = 'guild-1') {
    const guild = {
        id,
        client: { user: { id: 'bot-user' } },
        gateway: [],
        methods: null,
        adapterDestroyed: false,
        voiceAdapterCreator: (methods) => {
            guild.methods = methods;
            return {
                sendPayload: (payload) => { guild.gateway.push(payload); return true; },
                destroy: () => { guild.adapterDestroyed = true; }
            };
        }
    };
    return guild;
}

async function waitFor(check, ms = 3000) {
    const start = Date.now();
    while (!check()) {
        if (Date.now() - start > ms) throw new Error('condition not met in time');
        await new Promise(r => setTimeout(r, 10));
    }
}

let server;
let worker;
let voice;
let node;
let opened;
let warmed;
let onOpen;

beforeEach(async () => {
    mock.method(console, 'log', () => {});
    mock.method(console, 'warn', () => {});
    process.env.NODE_AUTH_SECRET = SECRET;
    voice = fakeVoice();
    opened = [];
    warmed = [];
    onOpen = () => {};
    worker = new VoiceWorker({
        voice,
        graceMs: 1000,
        warmTrackStream: (track, filter, bitrate) => warmed.push([track.uri, filter, bitrate]),
        checkAuth: (req) => req.headers['x-node-secret'] === SECRET,
        openTrackStream: async (track, seek, filter, bitrate) => {
            const stream = new PassThrough();
            stream.kill = () => { stream.killed = true; };
            track.realSource = 'YouTube (Direct)';
            opened.push({ track, seek, filter, bitrate, stream });
            onOpen(track, seek);
            return stream;
        },
        createResource: (stream, volume, bitrate) => ({ stream, resource: { volume: { setVolume(v) { this.value = v; } }, initial: volume, bitrate } })
    });
    server = http.createServer();
    worker.attach(server);
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    node = { id: `node-${Math.random()}`, name: 'test-node', host: '127.0.0.1', port: server.address().port };
});

afterEach(async () => {
    RemoteVoice.closeAll();
    worker.close();
    await new Promise(r => server.close(r));
    mock.restoreAll();
});

async function joinedSession(guild = fakeGuild()) {
    const session = RemoteVoice.createSession(node, { guild, channelId: 'chan-1', selfDeaf: true });
    await waitFor(() => voice.connections.length === 1);
    return { guild, session, nodeConn: voice.connections[0], nodePlayer: voice.players[0] };
}

test('the node joins through the bot gateway and receives the voice updates Discord sends back', async () => {
    const { guild, session, nodeConn } = await joinedSession();
    assert.equal(nodeConn.config.guildId, 'guild-1');
    assert.equal(nodeConn.config.channelId, 'chan-1');
    await waitFor(() => guild.gateway.length === 1);
    assert.deepEqual(guild.gateway[0], { op: 4, d: { guild_id: 'guild-1', channel_id: 'chan-1' } });

    guild.methods.onVoiceStateUpdate({ session_id: 's', user_id: 'bot-user', channel_id: 'chan-1' });
    guild.methods.onVoiceServerUpdate({ token: 't', endpoint: 'e', guild_id: 'guild-1' });
    await waitFor(() => nodeConn.packets.length === 2);
    assert.deepEqual(nodeConn.packets.map(p => p[0]), ['state', 'server']);

    nodeConn.setStatus('ready');
    await entersState(session.connection, 'ready', 2000);
    await waitFor(() => session.connection.ping.udp === 22);
});

test('a track plays on the node and its natural end reaches the bot as idle', async () => {
    const { session, nodeConn, nodePlayer } = await joinedSession();
    nodeConn.setStatus('ready');
    await entersState(session.connection, 'ready', 2000);

    const track = { uri: 'https://www.youtube.com/watch?v=abc', title: 'Song', identifier: 'abc', duration: 200 };
    const result = await session.player.playRemote({ track, seek: 30, filter: 'off', bitrate: '128k', volume: 70 });
    assert.equal(result.realSource, 'YouTube (Direct)');
    assert.equal(opened[0].seek, 30);
    assert.equal(opened[0].bitrate, '128k');
    assert.equal(voice.players[0].resource.bitrate, '128k', 'the last encoder before Discord gets it too');
    assert.equal(opened[0].track.uri, track.uri);

    nodePlayer.setStatus('playing');
    await entersState(session.player, 'playing', 2000);

    const idle = new Promise(r => session.player.once('idle', r));
    nodePlayer.setStatus('idle');
    await idle;
    assert.equal(opened[0].stream.killed, true);
});

test('a stop from the bot is not reported back as the track ending', async () => {
    const { session, nodeConn, nodePlayer } = await joinedSession();
    nodeConn.setStatus('ready');
    await session.player.playRemote({ track: { uri: 'u1', title: 'One' } });
    nodePlayer.setStatus('playing');
    await entersState(session.player, 'playing', 2000);

    const events = [];
    session.player.on('stateChange', (o, n) => events.push(n.status));
    assert.equal(session.player.stop(), true);
    await waitFor(() => nodePlayer.commands.includes('stop'));
    await new Promise(r => setTimeout(r, 100));
    assert.deepEqual(events, ['idle']);
});

test('a newer play supersedes one still opening, and only the newer one plays', async () => {
    const { session, nodeConn } = await joinedSession();
    nodeConn.setStatus('ready');
    const first = session.player.playRemote({ track: { uri: 'u1', title: 'One' } });
    const second = session.player.playRemote({ track: { uri: 'u2', title: 'Two' } });
    await assert.rejects(first, /superseded/);
    await second;
    await waitFor(() => opened.length === 2);
    assert.equal(opened[0].stream.killed, true);
});

test('a pause sent while the node is still buffering holds once audio starts', async () => {
    const { session, nodeConn, nodePlayer } = await joinedSession();
    nodeConn.setStatus('ready');
    await session.player.playRemote({ track: { uri: 'u1', title: 'One' } });
    nodePlayer.pause = function () {
        this.commands.push('pause');
        if (this.state.status !== 'playing') return false; // as @discordjs/voice does
        this.setStatus('paused');
        return true;
    };
    assert.equal(session.player.pause(), true);
    await waitFor(() => nodePlayer.commands.includes('pause'));
    nodePlayer.setStatus('playing');
    assert.equal(nodePlayer.state.status, 'paused');
    await new Promise(r => setTimeout(r, 50));
    assert.equal(session.player.state.status, 'paused');
});

test('pause and volume reach the node', async () => {
    const { session, nodeConn, nodePlayer } = await joinedSession();
    nodeConn.setStatus('ready');
    await session.player.playRemote({ track: { uri: 'u1', title: 'One' } });
    nodePlayer.setStatus('playing');
    await entersState(session.player, 'playing', 2000);

    assert.equal(session.player.pause(), true);
    session.player.setVolume(40);
    await waitFor(() => nodePlayer.commands.includes('pause'));
    await waitFor(() => nodePlayer.resource.volume.value === 0.4);
    assert.equal(session.player.state.status, 'paused');
});

test('a dropped link is resumed: the session is claimed back and an end missed meanwhile arrives', async () => {
    const { session, nodeConn, nodePlayer } = await joinedSession();
    nodeConn.setStatus('ready');
    await session.player.playRemote({ track: { uri: 'u1', title: 'One' } });
    nodePlayer.setStatus('playing');
    await entersState(session.player, 'playing', 2000);

    let lost = false;
    session.onLost = () => { lost = true; };
    for (const ws of worker.wss.clients) ws.terminate();
    await waitFor(() => !session.link.ready);
    nodePlayer.setStatus('idle'); // the song ends while the bot is away

    const idle = new Promise(r => session.player.once('idle', r));
    await idle;
    assert.equal(lost, false);
    assert.equal(voice.connections.length, 1);
    assert.equal(nodeConn.destroyedWithAdapter, undefined);
});

test('a node that lost the session tells the bot, which gives voice back to the player', async () => {
    const { session } = await joinedSession();
    const reason = new Promise(r => { session.onLost = r; });
    worker._destroySession(worker.sessions.get(session.sid), true);
    assert.match(await reason, /closed the voice session/);
});

test('a bot that never comes back loses its sessions silently, without leaving the channel', async () => {
    const { guild, nodeConn } = await joinedSession();
    await waitFor(() => guild.gateway.length === 1);
    RemoteVoice.closeAll();
    await waitFor(() => worker.sessions.size === 0, 3000);
    assert.equal(nodeConn.destroyedWithAdapter, false);
});

test('destroying the session leaves the channel from the bot gateway and closes the node side', async () => {
    const { guild, session, nodeConn } = await joinedSession();
    await waitFor(() => guild.gateway.length === 1);
    session.connection.destroy();
    assert.deepEqual(guild.gateway[1], { op: 4, d: { guild_id: 'guild-1', channel_id: null, self_mute: false, self_deaf: false } });
    assert.equal(guild.adapterDestroyed, true);
    await waitFor(() => worker.sessions.size === 0);
    assert.equal(nodeConn.destroyedWithAdapter, false);
});

test('a socket without the node secret is refused', async () => {
    const WebSocket = require('ws');
    const ws = new WebSocket(`ws://127.0.0.1:${node.port}/api/node/voice`);
    const outcome = await new Promise(r => {
        ws.on('open', () => r('open'));
        ws.on('error', () => r('refused'));
    });
    assert.equal(outcome, 'refused');
});

test('a measured track plays at its corrected volume, also after a volume change and a seek', async () => {
    const { session, nodeConn, nodePlayer } = await joinedSession();
    nodeConn.setStatus('ready');
    const track = { uri: 'u1', title: 'One', identifier: 'one' };
    onOpen = (t, seek) => { if (seek === 0 && t.identifier === 'one') t.gain = 0.5; };
    await session.player.playRemote({ track, volume: 80 });
    await waitFor(() => nodePlayer.resource?.volume.value === 0.4);
    session.player.setVolume(100);
    await waitFor(() => nodePlayer.resource.volume.value === 0.5);

    const before = nodePlayer.resource;
    await session.player.playRemote({ track, seek: 30, volume: 100 });
    await waitFor(() => nodePlayer.resource !== before && nodePlayer.resource.volume.value === 0.5);

    const seeked = nodePlayer.resource;
    await session.player.playRemote({ track: { uri: 'u2', title: 'Two', identifier: 'two' }, volume: 100 });
    await waitFor(() => nodePlayer.resource !== seeked);
    assert.equal(nodePlayer.resource.volume.value, undefined, 'the next song does not inherit it');
});

test('a correction measured mid-song is eased in, and never touches the next song', async () => {
    const { session, nodeConn, nodePlayer } = await joinedSession();
    nodeConn.setStatus('ready');
    await session.player.playRemote({ track: { uri: 'u1', title: 'One', identifier: 'one' }, volume: 100 });
    await waitFor(() => nodePlayer.resource);
    const first = nodePlayer.resource;
    opened[0].track.onGain(0.5);
    await waitFor(() => first.volume.value < 1);
    assert.ok(first.volume.value > 0.9, 'it starts near the old volume');

    await session.player.playRemote({ track: { uri: 'u2', title: 'Two', identifier: 'two' }, volume: 100 });
    await waitFor(() => nodePlayer.resource !== first);
    opened[0].track.onGain(0.2); // a late result for the song that is over
    await new Promise(r => setTimeout(r, 250));
    assert.equal(nodePlayer.resource.volume.value, undefined);
});

test('a song can be announced to the node before it is played', async () => {
    const { session } = await joinedSession();
    assert.equal(session.warm({ track: { uri: 'u1' }, filter: 'off', bitrate: '128k' }), true);
    await waitFor(() => warmed.length === 1);
    assert.deepEqual(warmed[0], ['u1', 'off', '128k']);
});
