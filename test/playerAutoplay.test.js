const { test, mock, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const Player = require('../src/Player');
const AutoplayEngine = require('../src/helpers/autoplayEngine');
const chart = require('../src/helpers/thailandChart');
const subscriptionManager = require('../src/billing/subscriptionManager');

beforeEach(() => {
    // Hermetic: no chart download and no subscription rows written for the test guild.
    mock.method(chart, 'refresh', async () => {});
    mock.method(subscriptionManager, 'isSupporter', () => true);
    mock.method(console, 'log', () => {});
    mock.method(console, 'warn', () => {});
});

afterEach(() => {
    mock.restoreAll();
    mock.timers.reset();
});

let nextId = 0;
function yt(title, author, extra = {}) {
    const identifier = `p${String(++nextId).padStart(10, '0')}`;
    return { title, author, identifier, uri: `https://www.youtube.com/watch?v=${identifier}`, duration: 200, isStream: false, ...extra };
}

/**
 * A Player with its voice/audio plumbing stubbed out, so the queue logic can run on its own.
 */
function makePlayer() {
    const player = Object.create(Player.prototype);
    const queue = [];
    queue.current = null;
    queue.previous = null;
    Object.assign(player, {
        guildId: 'test-guild',
        manager: { emit() {}, client: { user: { id: 'bot' } }, search: async () => ({ tracks: [] }) },
        connection: {},
        audioPlayer: { stop() {}, state: { status: 'idle' } },
        queue,
        loop: 'none',
        autoplay: false,
        playing: false,
        paused: false,
        _position: 0,
        playbackStartTime: 0,
        previousTracks: [],
        currentProcess: null,
        _playToken: 0,
        _advancing: false,
        _starting: false,
        _isSkipping: false,
        _failedTrack: null,
        _destroyed: false,
        _isStopping: false,
        _intentionalStop: false,
        _actionDebounceTimer: null,
        _preloadedAutoplayTrack: null,
        _preloadedAutoplaySeedTrackId: null,
        _autoplayPreloadTimer: null
    });
    player.enforceTierLimits = () => {};
    player._isAutoplayAllowed = () => true;
    player._triggerNodePrecache = () => {};
    player.autoplayEngine = new AutoplayEngine(player);
    return player;
}

function startPlaying(player, track, playedMs) {
    player.queue.current = track;
    player.autoplayEngine.recordTrackPlay(track);
    player.playing = true;
    player.playbackStartTime = Date.now() - playedMs;
}

test('a listener skipping early is feedback; playback breaking early is not', async () => {
    const skipped = makePlayer();
    startPlaying(skipped, yt('Artist A - Anchor', 'Artist A'), 60000);
    await skipped.skip();
    const disliked = yt('Artist B - Disliked', 'Artist B', { isAutoplay: true });
    startPlaying(skipped, disliked, 4000);
    await skipped.skip();
    assert.equal(skipped.autoplayEngine.skippedTracks.length, 1);
    assert.ok(skipped.autoplayEngine.buildSessionProfile().skippedArtists.has('artist b'));

    const broken = makePlayer();
    startPlaying(broken, yt('Artist A - Anchor', 'Artist A'), 60000);
    await broken.skip();
    startPlaying(broken, yt('Artist B - Broken Stream', 'Artist B', { isAutoplay: true }), 4000);
    await broken.skip({ failed: true });
    assert.equal(broken.autoplayEngine.skippedTracks.length, 0);
    assert.equal(broken.autoplayEngine.buildSessionProfile().skippedArtists.size, 0);
});

test('a track that broke after a long listen still counts as listened to', async () => {
    const player = makePlayer();
    startPlaying(player, yt('Artist A - Anchor', 'Artist A'), 60000);
    await player.skip();
    const pick = yt('Artist B - Good Song', 'Artist B', { isAutoplay: true, _autoplayHop: 1 });
    startPlaying(player, pick, 120000);
    await player.skip({ failed: true });
    assert.equal(player.autoplayEngine.skippedTracks.length, 0);
    assert.equal(player.autoplayEngine.likedAutoplay.length, 1);
});

test('advancing past a stream that never started does not record a skip', async () => {
    const player = makePlayer();
    const anchor = yt('Artist A - Requested Song', 'Artist A');
    startPlaying(player, yt('Artist Z - Earlier Song', 'Artist Z'), 60000);
    await player.skip();

    // playTrack() failed for the requested song: it flags the track and advances as a "skip".
    player.queue.current = anchor;
    player.autoplayEngine.recordTrackPlay(anchor);
    player.playing = false;
    player._failedTrack = anchor;
    player._isSkipping = true;
    await player._advanceQueue();

    assert.equal(player.autoplayEngine.skippedTracks.length, 0);
    // The request is still what the listener asked for, so it stays an anchor.
    assert.ok(player.autoplayEngine.anchors.some(a => a.identifier === anchor.identifier));
    assert.equal(player._failedTrack, null);
});

test('a preload that finishes after playback moved on is discarded', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

    const runPreload = async (afterSearchStarted) => {
        const player = makePlayer();
        player.autoplay = true;
        const current = yt('Artist A - Now Playing', 'Artist A');
        const candidate = yt('Artist B - Candidate', 'Artist B');
        player.queue.current = current;
        let finishSearch;
        player._findNextAutoplayTrack = () => new Promise(resolve => { finishSearch = resolve; });

        player._scheduleAutoplayPreload(current);
        t.mock.timers.tick(3000);
        await flush();
        afterSearchStarted(player, candidate);
        finishSearch(candidate);
        await flush();
        return { player, candidate };
    };

    const kept = await runPreload(() => {});
    assert.equal(kept.player._preloadedAutoplayTrack, kept.candidate);

    // The song ended (or was skipped) and the candidate itself is now the current track.
    const movedOn = await runPreload((player, candidate) => { player.queue.current = candidate; });
    assert.equal(movedOn.player._preloadedAutoplayTrack, null);

    // The queue is advancing and choosing its own next track right now.
    const advancing = await runPreload((player) => { player._advancing = true; });
    assert.equal(advancing.player._preloadedAutoplayTrack, null);
});
