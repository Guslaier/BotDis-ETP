const { test, mock, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const AutoplayEngine = require('../src/helpers/autoplayEngine');
const chart = require('../src/helpers/thailandChart');
const { SessionStore, restoreSession, restoreAll } = require('../src/helpers/sessionStore');

let file;
beforeEach(() => {
    file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sessions-')), 's.json');
    mock.method(console, 'log', () => {});
    mock.method(chart, 'refresh', async () => {});
});
afterEach(() => { mock.restoreAll(); fs.rmSync(path.dirname(file), { recursive: true, force: true }); });

const song = (id, over = {}) => ({ title: `Song ${id}`, author: 'A', uri: `https://www.youtube.com/watch?v=${id.padEnd(11, 'x')}`, identifier: id, duration: 200, length: 200000, requester: { id: 'u1', username: 'n', secret: 'x' }, ...over });

function fakePlayer(over = {}) {
    const queue = Object.assign([song('q1'), song('q2')], { current: song('cur') });
    const player = { guildId: 'g1', voiceId: 'v1', textId: 't1', connection: {}, queue, position: 61234, loop: 'queue', paused: false, previousTracks: [song('p1')], nowPlayingMessage: { id: 'm1' }, ...over };
    player.autoplayEngine = new AutoplayEngine(player);
    return player;
}
const managerWith = (...players) => ({ players: new Map(players.map(p => [p.guildId, p])) });

function world({ listeners = [{ user: { bot: false } }] } = {}) {
    const calls = { play: [], deleted: [], paused: 0 };
    const client = {
        guilds: { cache: new Map([['g1', { channels: { cache: new Map([['v1', { members: new Map(listeners.map((m, i) => [i, m])) }]]) } }]]) },
        channels: { cache: new Map([['t1', { messages: { delete: async (id) => { calls.deleted.push(id); } } }]]) }
    };
    const manager = {
        players: new Map(),
        createPlayer(o) {
            const p = { ...o, queue: Object.assign([], { current: null }), async playTrack(t, at) { this.queue.current = t; calls.play.push([t.identifier, at]); }, async pauseWhenPlaying() { calls.paused++; } };
            p.autoplayEngine = new AutoplayEngine(p);
            this.players.set(o.guildId, p);
            return p;
        }
    };
    return { client, manager, calls };
}

test('a room survives a restart: song, position, queue, loop and history', async () => {
    const before = new SessionStore({ file });
    before.load();
    before.closeSync(managerWith(fakePlayer()));
    assert.ok(!fs.readFileSync(file, 'utf8').includes('secret'), 'only the needed requester fields are kept');

    const { client, manager, calls } = world();
    await restoreAll(new SessionStore({ file }), { client, manager });
    const player = manager.players.get('g1');
    assert.deepEqual(calls.play, [['cur', 61234]]);
    assert.deepEqual(player.queue.map(t => t.identifier), ['q1', 'q2']);
    assert.equal(player.loop, 'queue');
    assert.equal(player.queue.previous.identifier, 'p1');
    assert.equal(player.queue[0].requester.id, 'u1');
    assert.deepEqual(calls.deleted, ['m1']);
    assert.equal(calls.paused, 0);
});

test('a paused room comes back paused', async () => {
    const store = new SessionStore({ file });
    store.load();
    store.closeSync(managerWith(fakePlayer({ paused: true })));
    const { client, manager, calls } = world();
    await restoreAll(new SessionStore({ file }), { client, manager });
    assert.equal(calls.paused, 1);
});

test('rooms that should not come back are left alone', async () => {
    const session = { guildId: 'g1', voiceId: 'v1', textId: 't1', current: song('cur'), queue: [] };
    let w = world({ listeners: [{ user: { bot: true } }] });
    assert.equal(await restoreSession(session, w), 'nobody is listening');
    w = world();
    assert.equal(await restoreSession({ ...session, voiceId: 'gone' }, w), 'voice channel is gone');
    assert.equal(await restoreSession(session, { ...w, checkSlot: () => false }), 'no free slot');
    w.manager.players.set('g1', {});
    assert.equal(await restoreSession(session, w), 'already playing again');
    assert.equal(w.calls.play.length, 0);
});

test('old sessions are ignored', () => {
    const store = new SessionStore({ file });
    store.load();
    store.closeSync(managerWith(fakePlayer()));
    mock.method(Date, 'now', () => new Date().getTime() + 11 * 60 * 1000);
    assert.equal(new SessionStore({ file }).load().length, 0);
});

test('a second restart before rooms are restored does not lose them', () => {
    const store = new SessionStore({ file });
    store.load();
    store.closeSync(managerWith(fakePlayer()));

    new SessionStore({ file }).closeSync(managerWith()); // stopped before it even read the file
    const midway = new SessionStore({ file });
    assert.equal(midway.load().length, 1);
    midway.closeSync(managerWith()); // stopped before it restored them
    assert.equal(new SessionStore({ file }).load().length, 1);
});

test('stopping the music clears what a crash would bring back', async () => {
    const store = new SessionStore({ file });
    store.load();
    await store.save(managerWith(fakePlayer()));
    assert.equal(new SessionStore({ file }).load().length, 1);
    await store.save(managerWith());
    assert.equal(new SessionStore({ file }).load().length, 0);
});

test('autoplay keeps its anchors and does not repeat songs after a restart', () => {
    const a = new AutoplayEngine({});
    const asked = song('asked', { title: 'เพลงทดสอบ', author: 'ศิลปิน' });
    const auto = song('auto1', { isAutoplay: true });
    a.recordTrackPlay(asked);
    a.recordTrackPlay(auto);
    const b = new AutoplayEngine({});
    b.importSession(JSON.parse(JSON.stringify(a.exportSession())), auto);
    b.recordTrackPlay(auto); // the resumed song starts again
    assert.deepEqual(b.anchors.map(x => x.title), ['เพลงทดสอบ']);
    assert.equal(b.anchors[0].scriptInfo.primary, 'thai');
    assert.equal(b.consecutiveAutoplayCount, 1);
    assert.ok(b.playedIds.has('asked') && b.playedIds.has('auto1'));
});
