const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const subscriptionManager = require('../src/billing/subscriptionManager');

function tier(t, supporter) {
    t.mock.method(subscriptionManager, 'isSupporter', () => supporter);
    t.mock.method(subscriptionManager, 'getGuildSubscription', () => ({ plan: supporter ? 'SUPPORTER' : 'FREE', expiresAt: Date.now() + 1000 }));
    return subscriptionManager.getTierConfig('1');
}

test('the public website shows the limits the bot really applies', async (t) => {
    const { PLAN_LIMITS } = await import('../frontend/src/planLimits.js');
    const free = tier(t, false);
    assert.deepEqual(PLAN_LIMITS.free, { queue: free.maxQueue, playlist: free.maxPlaylistTracks, kbps: parseInt(free.bitrate, 10), songMinutes: free.maxSongDuration / 60 });
    t.mock.restoreAll();
    const plus = tier(t, true);
    assert.deepEqual(PLAN_LIMITS.supporter, { queue: plus.maxQueue, playlist: plus.maxPlaylistTracks, kbps: parseInt(plus.bitrate, 10) });
    assert.equal(plus.maxSongDuration, Infinity);
});

test('no plan number is typed by hand in the Supporter page', () => {
    const page = fs.readFileSync(path.join(__dirname, '../frontend/src/components/TopupView.jsx'), 'utf8');
    assert.doesNotMatch(page, /\d+-Track Queue|\d+ (เพลง|songs)|\d+ kbps/);
});
