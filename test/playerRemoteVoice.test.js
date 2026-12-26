const { test, mock, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const Player = require('../src/Player');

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
