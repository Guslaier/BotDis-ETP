const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const lyricsHelper = require('../src/helpers/lyricsHelper');
const { follow, lineAt, renderWindow } = require('../src/helpers/liveLyrics');

afterEach(() => mock.restoreAll());
const LRC = '[ti:Test]\n[00:01.00]line one\n[00:03.50][00:09.00]chorus\n[00:06.00]\nno stamp';

test('timestamps are parsed, repeated and sorted', () => {
    assert.deepEqual(lyricsHelper.parseLrc(LRC), [
        { timeMs: 1000, text: 'line one' }, { timeMs: 3500, text: 'chorus' }, { timeMs: 6000, text: '' }, { timeMs: 9000, text: 'chorus' }
    ]);
    assert.equal(lyricsHelper.parseLrc('[offset:+500]\n[00:01.00]a')[0].timeMs, 500);
    assert.deepEqual(lyricsHelper.parseLrc('plain text'), []);
});

test('only lyrics timed for this recording of this song are followed', async () => {
    const reply = (list) => mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => list }));
    const track = { title: 'Test Song (Official MV)', author: 'Someone', duration: 200 };
    const get = (list) => { mock.restoreAll(); reply(list); lyricsHelper.cache.clear(); return lyricsHelper.getLyrics({ ...track }); };
    const hit = { trackName: 'Test Song', duration: 201, plainLyrics: 'plain', syncedLyrics: LRC };

    assert.equal((await get([hit])).synced.length, 4);
    const otherCut = await get([{ ...hit, duration: 230 }]);
    assert.deepEqual([otherCut.lyrics, otherCut.synced], ['plain', null]);
    assert.equal((await get([{ ...hit, trackName: 'Another Tune' }])).synced, null);
    const later = await get([{ ...hit, duration: 230, plainLyrics: 'first' }, hit]);
    assert.deepEqual([later.lyrics, later.synced.length], ['plain', 4]);
});

test('the window marks the current line and shows what is around it', () => {
    const lines = lyricsHelper.parseLrc(LRC);
    assert.equal(lineAt(lines, 0), -1);
    assert.equal(lineAt(lines, 3600), 1);
    assert.equal(renderWindow(lines, 1), 'line one\n**▶ chorus**\n♪\nchorus');
    assert.equal(renderWindow([{ timeMs: 0, text: 'a*b' }], -1), 'a\\*b');
});

test('the message follows the song, then ends as the full text', async () => {
    const track = {};
    const player = { position: 0, paused: false, queue: { current: track } };
    const edits = [];
    let stopped = 0;
    follow({ player, track, lines: lyricsHelper.parseLrc(LRC), minIntervalMs: 10, edit: async (text, final) => { edits.push(final ? 'FULL' : text.split('\n').find(l => l.startsWith('**')) || '-'); }, onStop: () => { stopped++; } });
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    await wait(30);
    player.position = 1000; await wait(1100);
    player.position = 3500; await wait(1100);
    player.queue.current = {}; await wait(1100);
    assert.deepEqual(edits, ['-', '**▶ line one**', '**▶ chorus**', 'FULL']);
    assert.equal(stopped, 1);
});

test('a deleted message ends the run quietly', async () => {
    const track = {};
    let tries = 0;
    follow({ player: { position: 0, queue: { current: track } }, track, lines: [{ timeMs: 0, text: 'a' }], minIntervalMs: 5, edit: async () => { tries++; throw new Error('Unknown Message'); } });
    await new Promise(r => setTimeout(r, 60));
    assert.equal(tries, 1);
});
