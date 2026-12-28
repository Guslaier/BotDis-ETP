const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const subscriptionManager = require('../src/billing/subscriptionManager');
const onboarding = require('../src/helpers/onboardingHelper');

function tier(t, supporter) {
    t.mock.method(subscriptionManager, 'isSupporter', () => supporter);
    t.mock.method(subscriptionManager, 'getGuildSubscription', () => ({ plan: supporter ? 'SUPPORTER' : 'FREE', expiresAt: Date.now() + 1000 }));
    return subscriptionManager.getTierConfig('1');
}

test('the welcome card states the real Supporter queue and playlist size', (t) => {
    const plan = tier(t, true);
    const card = onboarding.createWelcomeCard({ user: { username: 'GOOLIX', displayAvatarURL: () => 'https://example.com/a.png' } }, { id: '1', name: 'Server', iconURL: () => null });
    const text = JSON.stringify(card.embeds.map(e => e.toJSON()));
    assert.match(text, new RegExp(`Up to ${plan.maxQueue} songs & ${plan.maxPlaylistTracks} playlist items`));
});

test('free servers get songs up to 10 minutes, Supporters any length', (t) => {
    const free = tier(t, false);
    const tooLong = (track, plan) => subscriptionManager.exceedsSongLimit(track, plan);
    assert.equal(tooLong({ duration: 600 }, free), false);
    assert.equal(tooLong({ duration: 601 }, free), true);
    assert.equal(tooLong({ duration: 0, isStream: true }, free), true);
    t.mock.restoreAll();
    const plus = tier(t, true);
    assert.equal(tooLong({ duration: 7200 }, plus), false);
    assert.equal(tooLong({ duration: 0, isStream: true }, plus), false);
});

test('every way of adding a song uses that one rule', () => {
    for (const [file, times] of [['index.js', 1], ['commands/gplay.js', 1], ['commands/gskipplay.js', 1], ['src/helpers/planQueue.js', 1], ['commands/gplaylist.js', 0], ['commands/gfav.js', 0]]) {
        const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
        assert.equal(source.split('exceedsSongLimit(track, tierConfig)').length - 1, times, file);
        assert.doesNotMatch(source, /track\.duration > /, file);
    }
});
