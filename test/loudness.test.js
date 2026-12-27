const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const loudness = require('../src/helpers/loudness');

afterEach(() => { delete process.env.LOUDNESS_NORMALIZE; });
const db = (gain) => 20 * Math.log10(gain);

test('reads the final summary, not the running values before it', () => {
    const out = 't: 1 I: -30.0 LUFS\nSummary:\n\n  Integrated loudness:\n    I:         -8.4 LUFS\n    Threshold: -18.5 LUFS\n\n  Sample peak:\n    Peak:        0.3 dBFS\n';
    assert.deepEqual(loudness.parseSummary(out), { lufs: -8.4, peak: 0.3 });
    assert.equal(loudness.parseSummary('no audio'), null);
});

test('loud songs are turned down to the target', () => {
    assert.ok(Math.abs(db(loudness.gainFor({ lufs: -8, peak: 0 }, -14)) + 6) < 0.01);
    assert.ok(Math.abs(db(loudness.gainFor({ lufs: 5, peak: 0 }, -14)) + 12) < 0.01, 'cut is bounded');
});

test('quiet songs are boosted only as far as their peak allows', () => {
    assert.ok(Math.abs(db(loudness.gainFor({ lufs: -18, peak: -3 }, -14)) - 2) < 0.01);
    assert.equal(loudness.gainFor({ lufs: -18, peak: 0.3 }, -14), 1);
    assert.ok(Math.abs(db(loudness.gainFor({ lufs: -30, peak: -20 }, -14)) - 6) < 0.01, 'boost is bounded');
});

test('unknown, silent or disabled leaves the volume alone', () => {
    assert.equal(loudness.gainFor(null), 1);
    assert.equal(loudness.gainFor({ lufs: -70, peak: -70 }), 1);
    process.env.LOUDNESS_NORMALIZE = 'off';
    assert.equal(loudness.gainFor({ lufs: -5, peak: 0 }), 1);
});
