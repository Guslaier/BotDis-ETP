const { test, mock, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('events');
const Player = require('../src/Player');
const nodeRouter = require('../src/cluster/NodeRouter');

beforeEach(() => {
    mock.method(console, 'log', () => {});
    mock.method(console, 'warn', () => {});
});

afterEach(() => mock.restoreAll());

function remotePlayer() {
    const calls = { playRemote: [], volume: [] };
    const remoteAudio = {
        state: { status: 'idle' },
        playRemote: async (req) => { calls.playRemote.push(req); return { realSource: 'SoundCloud (Bypass Fallback)', fallbackUri: 'sc://x' }; },
        setVolume: (v) => calls.volume.push(v),
        removeAllListeners() {}
    };
    const session = { player: remoteAudio };
    const player = Object.create(Player.prototype);
    const queue = [];
    queue.current = null;
    Object.assign(player, {
        guildId: 'g1',
        manager: { client: { guilds: { cache: new Map([['g1', { id: 'g1' }]]) } }, emit() {} },
        voiceSession: session,
        connection: { removeAllListeners() {} },
        audioPlayer: remoteAudio,
        queue,
        volume: 80,
        audioFilter: 'off',
        playing: false,
        paused: false,
        _position: 0,
        playbackStartTime: 0,
        _playToken: 1,
        _starting: false,
        _destroyed: false,
        _isStopping: false
    });
    player.getBitrate = () => '128k';
    return { player, session, calls };
}

test('remote voice plays on the node with the player settings and keeps the real source', async () => {
    const { player, calls } = remotePlayer();
    const track = { uri: 'u', title: 'T' };
    assert.equal(await player._startAudio(track, 12, 1), true);
    assert.deepEqual(calls.playRemote[0], { track, seek: 12, filter: 'off', bitrate: '128k', volume: 80 });
    assert.equal(track.realSource, 'SoundCloud (Bypass Fallback)');

    player.currentResource.volume.setVolume(0.5);
    assert.deepEqual(calls.volume, [50]);
});

test('a play that was overtaken while the node opened it reports as not started', async () => {
    const { player } = remotePlayer();
    const pending = player._startAudio({ uri: 'u', title: 'T' }, 0, 1);
    player._playToken++;
    assert.equal(await pending, false);
});

test('losing the node moves voice home and resumes the track where it was', async () => {
    const { player, session } = remotePlayer();
    const track = { uri: 'u', title: 'T' };
    player.queue.current = track;
    player.playing = true;
    player._position = 0;
    player.playbackStartTime = Date.now() - 42000;

    const local = { connection: { local: true }, audio: { local: true } };
    player._setupLocalVoice = function () { this.connection = local.connection; this.audioPlayer = local.audio; };
    player._setupAudioPlayer = () => {};
    const seeks = [];
    player._executeSeek = async (pos) => { seeks.push(pos); };

    player._onRemoteVoiceLost(session, 'node restarted');
    assert.equal(player.voiceSession, null);
    assert.equal(player.connection, local.connection);
    assert.equal(player.audioPlayer, local.audio);
    assert.equal(player.queue.current, track);
    assert.equal(seeks.length, 1);
    assert.ok(seeks[0] >= 41000 && seeks[0] <= 43000, `resumed at ${seeks[0]}`);
});

test('a lost notice from a session this player already left is ignored', () => {
    const { player } = remotePlayer();
    let movedHome = false;
    player._setupLocalVoice = () => { movedHome = true; };
    player._onRemoteVoiceLost({ player: {} }, 'stale');
    assert.equal(movedHome, false);
});

function fakeConnection(status) {
    const connection = new EventEmitter();
    connection.state = { status };
    connection.destroy = (leave) => { connection.destroyedWith = leave; };
    return connection;
}

function fakeAudio() {
    const audio = new EventEmitter();
    audio.state = { status: 'idle' };
    audio.stop = () => { audio.stopped = true; };
    return audio;
}

test('voice that fell back to the bot returns to a node between songs, without leaving the channel', () => {
    const { player } = remotePlayer();
    const connection = fakeConnection('ready');
    const audioPlayer = fakeAudio();
    Object.assign(player, { voiceSession: null, connection, audioPlayer, _voiceFellBack: true, _voiceReturnAt: Date.now() + 60000 });
    const node = { id: 'n', name: 'n' };
    mock.method(nodeRouter, 'selectVoiceNode', () => node);
    const moves = [];
    player._setupRemoteVoice = function (guild, target) { moves.push(target); this.connection = fakeConnection('ready'); this.audioPlayer = fakeAudio(); };

    player._returnVoiceToNode();
    assert.equal(moves.length, 0, 'not right after the failure');
    player._voiceReturnAt = 0;
    player._returnVoiceToNode();
    assert.deepEqual(moves, [node]);
    assert.equal(connection.destroyedWith, false);
    assert.equal(audioPlayer.stopped, true);
    player._returnVoiceToNode();
    assert.equal(moves.length, 1);
});

test('a node that never connects hands voice to the bot', async () => {
    const { player } = remotePlayer();
    const connection = fakeConnection('signalling');
    let detached = false;
    Object.assign(player, { connection, voiceSession: { player: {}, detach() { detached = true; } } });
    const home = fakeConnection('ready');
    player._setupLocalVoice = function () { this.connection = home; this.audioPlayer = fakeAudio(); };
    mock.method(globalThis, 'setTimeout', ((real) => (fn, ms, ...a) => real(fn, Math.min(ms, 20), ...a))(setTimeout));

    await player._waitForVoice();
    assert.equal(player.connection, home);
    assert.equal(player.voiceSession, null);
    assert.equal(detached, true);
    assert.equal(player._voiceFellBack, true);
});

test('only a song about to be heard is announced to the node', () => {
    const { player } = remotePlayer();
    const warmed = [];
    player.voiceSession.warm = (req) => warmed.push(req.track.uri);
    player.warmUp({ uri: 'idle' });
    player.playing = true;
    player.warmUp({ uri: 'later' });
    player.warmUp({ uri: 'now' }, true);
    player.voiceSession = null;
    player.warmUp({ uri: 'local' }, true);
    assert.deepEqual(warmed, ['idle', 'now']);
});

test('a restored song starts where it stopped', async () => {
    const { player, calls } = remotePlayer();
    Object.assign(player, { connection: fakeConnection('ready'), _preloadedAutoplayTrack: null, autoplayEngine: { recordTrackPlay() {} } });
    player.audioPlayer.stop = () => {};
    player._preCacheNextTrack = () => {};
    player._scheduleAutoplayPreload = () => {};
    await player.playTrack({ uri: 'u', title: 'T' }, 61234);
    assert.equal(calls.playRemote[0].seek, 61);
    assert.equal(player.position, 61234);
});
