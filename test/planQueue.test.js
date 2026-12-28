const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const subscriptionManager = require('../src/billing/subscriptionManager');
const featureManager = require('../src/helpers/featureManager');
const favoriteManager = require('../src/helpers/favoriteManager');
const i18n = require('../src/helpers/i18nHelper');

const GUILD = 'plan-queue-test';
const song = (n, duration = 200) => ({ title: `Song ${n}`, uri: `https://example.com/${n}`, duration });
const songs = (count, duration) => Array.from({ length: count }, (_, i) => song(i + 1, duration));

/** Runs a real command in a pretend room and returns what was queued and what the user was told. */
async function run(t, command, { supporter = false, found = [], favorites = null, queued = 0, options = {} } = {}) {
    t.mock.method(subscriptionManager, 'isSupporter', () => supporter);
    t.mock.method(subscriptionManager, 'getGuildSubscription', () => ({ plan: supporter ? 'SUPPORTER' : 'FREE', expiresAt: Date.now() + 1000 }));
    t.mock.method(subscriptionManager, 'checkStreamSlot', () => ({ allowed: true }));
    t.mock.method(featureManager, 'checkAccess', () => ({ allowed: true }));
    if (favorites) t.mock.method(favoriteManager, 'getFavorites', () => favorites);

    const queue = songs(queued);
    queue.add = (track) => queue.push(track);
    let skips = 0;
    const player = { queue, playing: true, skip: () => { skips++; } };
    const replies = [];
    const reply = async (message) => { replies.push(message); };
    const interaction = {
        guild: { id: GUILD }, guildId: GUILD, channel: { id: 't1' }, channelId: 't1',
        user: { id: 'u1' }, member: { voice: { channel: { id: 'v1' } } },
        options: {
            getSubcommand: () => options.sub ?? null,
            getString: () => options.query ?? 'https://example.com/playlist',
            getInteger: () => options.limit ?? null,
            getBoolean: () => options.playlist ?? null
        },
        deferReply: async () => {}, reply, followUp: reply, editReply: reply
    };
    const kazagumo = {
        players: new Map([[GUILD, player]]),
        search: async (query) => favorites
            ? { type: 'TRACK', tracks: favorites.filter(f => f.uri === query && !f.gone) }
            : { type: 'PLAYLIST', playlistName: 'Mix', tracks: found }
    };
    await require(`../commands/${command}`).run({ user: { displayAvatarURL: () => null } }, interaction, kazagumo);
    const text = replies.map(r => r.embeds?.[0]?.data?.description ?? r.content).join('\n');
    return { added: queue.length - queued, text, skips, queue };
}

const say = (key, vars) => i18n.t(GUILD, key, vars);

test('a playlist gives a free server 5 songs and a Supporter 25, from either command', async (t) => {
    for (const command of ['gplay', 'gplaylist']) {
        const free = await run(t, command, { found: songs(25), options: { playlist: true } });
        assert.equal(free.added, 5, command);
        assert.ok(free.text.includes(say('PLAYLIST_LIMIT_FREE')), `${command} says why only 5 were added`);
        const plus = await run(t, command, { supporter: true, found: songs(25), options: { playlist: true } });
        assert.equal(plus.added, 25, command);
        assert.ok(!plus.text.includes(say('PLAYLIST_LIMIT_FREE')), command);
    }
});

test('/gskipplay puts a playlist first, within the same limits', async (t) => {
    const free = await run(t, 'gskipplay', { queued: 2, found: [song('long', 900), ...songs(25)] });
    assert.deepEqual([free.added, free.skips], [5, 1]);
    assert.deepEqual(free.queue.map(track => track.title), [1, 2, 3, 4, 5, 1, 2].map(n => `Song ${n}`));
    assert.ok(free.text.includes(say('PLAYLIST_LIMIT_FREE')));
    assert.ok(free.text.includes(say('PLAYLIST_SKIPPED_30MIN', { count: 1 })));
    assert.equal((await run(t, 'gskipplay', { supporter: true, found: songs(25) })).added, 25);

    const allLong = await run(t, 'gskipplay', { found: songs(3, 900) });
    assert.deepEqual([allLong.added, allLong.skips], [0, 0], 'the current song keeps playing');
    assert.equal(allLong.text, say('PLAYLIST_SKIPPED_30MIN', { count: 3 }));
});

test('a Supporter still gets the whole playlist when many songs are waiting', async (t) => {
    assert.equal((await run(t, 'gplay', { supporter: true, queued: 60, found: songs(25) })).added, 25);
});

test('/gplaylist adds as many songs as were asked for', async (t) => {
    assert.equal((await run(t, 'gplaylist', { found: songs(5), options: { limit: 3 } })).added, 3);
});

test('songs that are too long do not use up the 5', async (t) => {
    const result = await run(t, 'gplay', { found: [song('long', 900), ...songs(6)] });
    assert.equal(result.added, 5);
    assert.ok(result.text.includes(say('PLAYLIST_SKIPPED_30MIN', { count: 1 })));
});

test('a full queue is explained with the limit of the plan in use', async (t) => {
    const free = await run(t, 'gplay', { queued: 13, found: songs(5) });
    assert.equal(free.added, 2);
    assert.ok(free.text.includes(say('QUEUE_LIMIT_FREE')));
    const plus = await run(t, 'gplay', { supporter: true, queued: 98, found: songs(5) });
    assert.equal(plus.added, 2);
    assert.ok(plus.text.includes(say('QUEUE_LIMIT_SUPPORTER')));
    assert.ok(!plus.text.includes(say('QUEUE_LIMIT_FREE')));
});

test('/gfav play says which favorites it left out', async (t) => {
    const play = (more) => run(t, 'gfav', { options: { sub: 'play' }, ...more });
    const favorites = [song('a'), song('long', 900), song('b')];

    const free = await play({ favorites });
    assert.equal(free.added, 2);
    assert.ok(free.text.includes(say('FAV_PLAY_ADDED', { count: 2 })));
    assert.ok(free.text.includes(say('PLAYLIST_SKIPPED_30MIN', { count: 1 })));

    const plus = await play({ favorites, supporter: true });
    assert.equal(plus.added, 3);
    assert.equal(plus.text, say('FAV_PLAY_ADDED', { count: 3 }));

    const allLong = await play({ favorites: [song('long', 900)] });
    assert.equal(allLong.added, 0);
    assert.ok(allLong.text.startsWith(say('FAV_NONE_ADDED')));

    const many = await play({ favorites: songs(20) });
    assert.equal(many.added, 15, 'favorites are not a playlist, so only the queue size limits them');
    assert.ok(many.text.includes(say('QUEUE_LIMIT_FREE')));

    assert.equal((await play({ favorites: [{ ...song('x'), gone: true }] })).text, say('TRACK_NOT_FOUND'));
});

test('the player card adds playlists through the same limit', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
    assert.match(source, /planQueue\.addPlaylist\(player, result\.tracks, tierConfig\)/);
    assert.doesNotMatch(source, /for \(const track of result\.tracks\)/);
});

test('the help and the README state the real playlist sizes', (t) => {
    const limits = {};
    for (const supporter of [false, true]) {
        t.mock.method(subscriptionManager, 'isSupporter', () => supporter);
        t.mock.method(subscriptionManager, 'getGuildSubscription', () => ({ plan: supporter ? 'SUPPORTER' : 'FREE', expiresAt: Date.now() + 1000 }));
        limits[supporter ? 'plus' : 'free'] = subscriptionManager.getTierConfig(GUILD).maxPlaylistTracks;
    }
    const lines = ['commands/ghelp.js', 'README.md'].flatMap(file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8')
        .split('\n').filter(line => /`\/gplaylist/.test(line)));
    assert.equal(lines.length, 3, 'Thai help, English help and README');
    for (const line of lines) {
        assert.deepEqual(line.match(/\d+/g).map(Number), [limits.free, limits.plus], line.trim());
    }
});
