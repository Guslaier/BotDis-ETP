const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const subscriptionManager = require('../src/billing/subscriptionManager');
const campaignManager = require('../src/campaigns/campaignManager');
const banManager = require('../src/moderation/banManager');
const featureManager = require('../src/helpers/featureManager');
const favoriteManager = require('../src/helpers/favoriteManager');
const i18n = require('../src/helpers/i18nHelper');

const FREE_ROOMS = 2;
const ALL_ROOMS = 4;
const COMMANDS = ['gplay', 'gplaylist', 'gskipplay', 'gfav'];
const song = { title: 'Song', uri: 'https://example.com/1', duration: 200 };

function quota(t, { supporters = [], banned = null } = {}) {
    t.mock.method(subscriptionManager, 'getConfig', () => ({ maxFreeStreams: FREE_ROOMS, maxTotalStreams: ALL_ROOMS }));
    t.mock.method(subscriptionManager, 'isSupporter', (id) => supporters.includes(id));
    t.mock.method(subscriptionManager, 'getGuildSubscription', (id) => ({ plan: supporters.includes(id) ? 'SUPPORTER' : 'FREE', expiresAt: Date.now() + 1000 }));
    t.mock.method(campaignManager, 'getActiveCampaign', () => null);
    t.mock.method(banManager, 'getBanInfo', (id) => (id === banned ? { isPermanent: true, reason: 'test' } : null));
    t.mock.method(featureManager, 'checkAccess', () => ({ allowed: true }));
    t.mock.method(favoriteManager, 'getFavorites', () => [song]);
}

function room() {
    const queue = [];
    queue.add = (track) => queue.push(track);
    return { connection: {}, queue, playing: true, skip() {}, play: async () => {} };
}

/** Runs a real command from `guildId` while the rooms in `open` are in use. */
async function run(command, guildId, open) {
    const players = new Map(open.map(id => [id, room()]));
    const replies = [];
    const reply = async (message) => { replies.push(message); };
    await require(`../commands/${command}`).run({ user: { displayAvatarURL: () => null } }, {
        guild: { id: guildId }, guildId, channel: { id: 't1' }, channelId: 't1',
        user: { id: 'u1' }, member: { voice: { channel: { id: 'v1' } } },
        options: { getSubcommand: () => 'play', getString: () => 'song', getInteger: () => null, getBoolean: () => null },
        deferReply: async () => {}, reply, followUp: reply, editReply: reply
    }, {
        players,
        createPlayer: async () => { players.set(guildId, room()); return players.get(guildId); },
        search: async () => ({ type: 'TRACK', tracks: [song] })
    });
    return { opened: players.has(guildId) && !open.includes(guildId), added: players.get(guildId)?.queue.length || 0, reply: replies[0] };
}

const text = (reply) => reply.embeds[0].data.description;

test('no command opens a room for a free server once the free rooms are taken', async (t) => {
    quota(t);
    for (const command of COMMANDS) {
        const result = await run(command, 'new', ['a', 'b']);
        assert.equal(result.opened, false, command);
        assert.equal(text(result.reply), i18n.t('new', 'SLOTS_FULL', { current: 2, max: FREE_ROOMS }), command);
        assert.match(result.reply.components[0].components[0].data.url, /\/donate\?guild=new&/, command);
    }
});

test('every command opens a room while there is space', async (t) => {
    quota(t);
    for (const command of COMMANDS) {
        const result = await run(command, 'new', ['a']);
        assert.deepEqual([result.opened, result.added], [true, 1], command);
    }
});

test('a room that is already playing can still add songs when the quota is full', async (t) => {
    quota(t);
    for (const command of COMMANDS) {
        assert.equal((await run(command, 'a', ['a', 'b'])).added, 1, command);
    }
});

test('Supporters get in while the free rooms are full, until every room is taken', async (t) => {
    quota(t, { supporters: ['plus', 's1', 's2'] });
    for (const command of COMMANDS) {
        assert.equal((await run(command, 'plus', ['a', 'b'])).opened, true, command);
        const full = await run(command, 'plus', ['a', 'b', 's1', 's2']);
        assert.equal(full.opened, false, command);
        assert.equal(text(full.reply), i18n.t('plus', 'CLUSTER_FULL'), command);
    }
});

test('a banned server is refused even in a room that is already open', (t) => {
    quota(t, { banned: 'a' });
    assert.equal(subscriptionManager.checkStreamSlot('a', { players: new Map([['a', room()]]) }, null).reason, 'GUILD_BANNED');
});

test('a room that has closed does not keep its slot', (t) => {
    quota(t);
    const players = new Map([['a', room()], ['b', room()], ['gone', { ...room(), _destroyed: true }]]);
    assert.equal(subscriptionManager.checkStreamSlot('gone', { players }, null).reason, 'FREE_SLOTS_FULL');
});

test('everything that can open a room asks for a slot first', () => {
    const root = path.join(__dirname, '..');
    const files = ['index.js', ...fs.readdirSync(path.join(root, 'commands')).map(file => `commands/${file}`)];
    const opening = files.filter(file => fs.readFileSync(path.join(root, file), 'utf8').includes('.createPlayer('));
    assert.equal(opening.length, 5);
    for (const file of opening) {
        const source = fs.readFileSync(path.join(root, file), 'utf8');
        const asks = source.indexOf('roomQuota.refusal(');
        assert.ok(asks > 0 && asks < source.indexOf('.createPlayer('), file);
    }
});
