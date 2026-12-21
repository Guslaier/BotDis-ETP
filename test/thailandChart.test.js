const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../src/helpers/autoplayEngine');
const chart = require('../src/helpers/thailandChart');

test('Thai chart boosts matching songs within the same music market', async t => {
    const fetchMock = t.mock.method(global, 'fetch', async () => ({
        ok: true,
        json: async () => ({ feed: { results: [
            { name: 'เพลงไทย', artistName: 'Artist' },
            { name: 'Ditto', artistName: 'NewJeans' }
        ] } })
    }));
    const engine = new Engine({});
    engine.recordTrackPlay({ title: 'Dynamite', author: 'BTS', identifier: 'abcdefghijk' });
    await chart.refresh(Engine.parseTrackIdentity);
    assert.equal(fetchMock.mock.callCount(), 1);
    const profile = engine.buildSessionProfile();
    const track = { title: 'NewJeans - Ditto (Official MV)', author: 'NewJeans', identifier: '12345678901', duration: 180 };
    const score = () => engine._scoreCandidates([], profile, null, 600, [track]);
    assert.equal(score().thailandRank, 2);
    assert.equal(chart.rankOf(Engine.parseTrackIdentity({ title: 'Ditto', author: 'Other' })), null);
    profile.dominantScript = 'thai';
    assert.equal(score().thailandRank, undefined);
    profile.dominantScript = 'japanese';
    assert.equal(score().thailandRank, undefined);
});
