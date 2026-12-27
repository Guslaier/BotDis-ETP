const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('stream');
const WarmStreams = require('../src/cluster/WarmStreams');

function setup(opts = {}) {
    const opened = [];
    const warm = new WarmStreams({
        ...opts,
        open: opts.open || (async (track) => {
            const stream = new PassThrough();
            stream.kill = () => { stream.killed = true; stream.destroy(); };
            opened.push(stream);
            track.realSource = 'YouTube (Direct)';
            return stream;
        })
    });
    return { warm, opened };
}
const track = (over) => ({ identifier: 'id1', uri: 'https://y.test/1', isStream: false, ...over });

test('a play claims the stream opened ahead of it, with its source', async () => {
    const { warm, opened } = setup();
    assert.equal(warm.warm(track()), true);
    assert.equal(warm.warm(track()), false, 'not opened twice');
    const playing = track();
    assert.equal(await warm.claim(playing), opened[0]);
    assert.equal(playing.realSource, 'YouTube (Direct)');
    assert.equal(await warm.claim(track()), null, 'claimed once');
});

test('a stream opened for other settings is dropped instead of played', async () => {
    for (const [filter, bitrate, over] of [['nightcore', '64k'], ['off', '128k'], ['off', '64k', { isStream: true }]]) {
        const { warm, opened } = setup();
        warm.warm(track());
        assert.equal(await warm.claim(track(over), filter, bitrate), null);
        await new Promise(setImmediate);
        assert.equal(opened[0].killed, true);
    }
});

test('unclaimed streams are closed, and only a few are held', async () => {
    const { warm, opened } = setup({ ttlMs: 20, max: 1 });
    warm.warm(track());
    assert.equal(warm.warm(track({ identifier: 'id2' })), false);
    await new Promise(r => setTimeout(r, 60));
    assert.equal(opened[0].killed, true);
    assert.equal(warm.entries.size, 0);
});

test('a failed warm-up falls back to a normal open', async () => {
    const { warm } = setup({ open: async () => { throw new Error('403'); } });
    warm.warm(track());
    assert.equal(await warm.claim(track()), null);
});
