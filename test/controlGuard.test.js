const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const settings = require('../src/helpers/settingsManager');
const guard = require('../src/helpers/controlGuard');
const help = require('../commands/ghelp');

afterEach(() => mock.restoreAll());

function room({ djRole = null, roleExists = true, listeners = ['a', 'b', 'c'] } = {}) {
    mock.method(settings, 'getGuildDjRole', () => djRole);
    const members = new Map(listeners.map(id => [id, { id, user: { bot: false } }]));
    members.set('bot', { id: 'bot', user: { bot: true } });
    const guild = {
        ownerId: 'owner',
        channels: { cache: new Map([['v1', { members }]]) },
        roles: { cache: new Map(roleExists && djRole ? [[djRole, {}]] : []) }
    };
    const player = { voiceId: 'v1', queue: { current: { title: 'T', requester: { id: 'z' } } } };
    const as = (userId, over = {}) => ({
        guild, guildId: 'g', commandName: 'gskip', customId: 'music_skip', user: { id: userId },
        member: { voice: { channelId: over.channel === undefined ? 'v1' : over.channel }, roles: { cache: new Map((over.roles || []).map(r => [r, {}])) }, permissions: { has: () => Boolean(over.manager) } },
        options: { data: over.options || [] },
        ...over.interaction
    });
    return { player, as };
}

test('someone outside the voice channel cannot control playback by command', () => {
    const { player, as } = room();
    for (const commandName of guard.CONTROL_COMMANDS) {
        const i = as('a', { channel: 'other', options: [{}], interaction: { commandName } });
        assert.equal(guard.checkCommand(i, player).key, 'VOICE_SAME_REQUIRED', commandName);
    }
    assert.equal(guard.checkCommand(as('a', { channel: null }), player).key, 'VOICE_SAME_REQUIRED');
    assert.equal(guard.checkCommand(as('a'), player).allowed, true);
});

test('harmless commands and rooms with nothing playing are not guarded', () => {
    const { player, as } = room();
    assert.equal(guard.checkCommand(as('a', { channel: null, interaction: { commandName: 'gqueue' } }), player).allowed, true);
    assert.equal(guard.checkCommand(as('a', { channel: null, interaction: { commandName: 'gvolume' } }), player).allowed, true);
    assert.equal(guard.checkCommand(as('a', { channel: null }), undefined).allowed, true);
});

test('a DJ role limits control to DJs and server managers', () => {
    const { player, as } = room({ djRole: 'dj' });
    const stop = { interaction: { commandName: 'gstop' } };
    assert.equal(guard.checkCommand(as('a', stop), player).key, 'DJ_ONLY');
    assert.equal(guard.checkCommand(as('a', { ...stop, roles: ['dj'] }), player).allowed, true);
    assert.equal(guard.checkCommand(as('a', { ...stop, manager: true }), player).allowed, true);
    assert.equal(guard.checkCommand(as('owner', stop), player).allowed, true);
    assert.equal(guard.checkButton(as('a', { interaction: { customId: 'music_stop' } }), player).key, 'DJ_ONLY');
    assert.equal(guard.checkButton(as('a', { interaction: { customId: 'music_add_song' } }), player).allowed, true);
});

test('a deleted DJ role and a lone listener are never locked out', () => {
    let r = room({ djRole: 'dj', roleExists: false });
    assert.equal(guard.checkCommand(r.as('a', { interaction: { commandName: 'gstop' } }), r.player).allowed, true);
    mock.restoreAll();
    r = room({ djRole: 'dj', listeners: ['a'] });
    assert.equal(guard.checkCommand(r.as('a', { interaction: { commandName: 'gstop' } }), r.player).allowed, true);
});

test('others vote to skip; a majority skips and votes do not carry over to the next song', () => {
    const { player, as } = room({ djRole: 'dj', listeners: ['a', 'b', 'c'] });
    const first = guard.checkCommand(as('a'), player);
    assert.deepEqual([first.allowed, first.vars.votes, first.vars.needed, first.public], [false, 1, 2, true]);
    assert.equal(guard.checkCommand(as('a'), player).vars.votes, 1, 'the same person counts once');
    player.queue.current = { title: 'next', requester: { id: 'z' } };
    assert.equal(guard.checkCommand(as('b'), player).vars.votes, 1);
    assert.equal(guard.checkButton(as('c'), player).allowed, true);
});

test('you may skip your own request, but not an autoplay pick made in your name', () => {
    const { player, as } = room({ djRole: 'dj' });
    player.queue.current.requester = { id: 'a' };
    assert.equal(guard.checkCommand(as('a'), player).allowed, true);
    player.queue.current = { title: 'auto', isAutoplay: true, requester: { id: 'a' } };
    assert.equal(guard.checkCommand(as('a'), player).allowed, false);
});

test('the help card stays within Discord embed limits in both languages', async () => {
    for (const lang of ['th', 'en']) {
        mock.method(settings, 'getGuildLanguage', () => lang);
        let sent;
        await help.run({ user: { displayAvatarURL: () => 'https://x.test/a.png' } }, { guild: { id: 'g' }, user: { displayAvatarURL: () => 'https://x.test/b.png' }, reply: (m) => { sent = m.embeds[0].toJSON(); } });
        for (const f of sent.fields) assert.ok(f.value.length <= 1024, `${lang} ${f.name}: ${f.value.length}`);
        mock.restoreAll();
    }
});
