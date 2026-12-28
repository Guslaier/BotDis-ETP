const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { PermissionsBitField, PermissionFlagsBits: P } = require('discord.js');
const perms = require('../src/helpers/botPermissions');
const i18n = require('../src/helpers/i18nHelper');

const NORMAL = BigInt(perms.INVITE_PERMISSIONS);

/** A server where the bot has `granted` in the caller's voice room and text channel. */
function call({ voice = NORMAL, text = NORMAL, full = false, inVoice = true, thread = false, command = 'gplay', sub = null, me = {} } = {}) {
    const channel = (id, bits, more) => ({ id, permissionsFor: () => new PermissionsBitField(bits), ...more });
    return {
        commandName: command,
        guild: { members: { me } },
        member: { voice: { channel: inVoice ? channel('v1', voice, { full }) : null } },
        channel: channel('t1', text, { isThread: () => thread }),
        options: { getSubcommand: () => sub }
    };
}

test('the invite asks for what the bot uses and never for Administrator', () => {
    const asked = new PermissionsBitField(NORMAL);
    assert.deepEqual(asked.toArray().sort(), ['Connect', 'EmbedLinks', 'ReadMessageHistory', 'SendMessages', 'SendMessagesInThreads', 'Speak', 'ViewChannel']);
    assert.equal(new URL(perms.inviteUrl('123')).searchParams.get('permissions'), perms.INVITE_PERMISSIONS);
    assert.equal(new URL(perms.inviteUrl('123')).searchParams.get('scope'), 'bot applications.commands');
});

test('the website uses the same invite as the bot, and no Administrator link is left', async () => {
    const web = await import('../frontend/src/botInvite.js');
    assert.equal(web.DEFAULT_INVITE_URL, perms.inviteUrl(web.DEFAULT_CLIENT_ID));
    for (const file of ['src/web/AdminServer.js', 'frontend/src/components/AddBotView.jsx', 'frontend/src/components/TopupView.jsx']) {
        assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), /permissions=8\b/, file);
    }
});

test('a freshly invited bot can join, speak and post its card', () => {
    assert.equal(perms.checkCommand(call()).allowed, true);
    assert.equal(perms.canPostCard(call()), true);
    assert.equal(perms.canPostCard(call({ thread: true })), true);
});

test('a room the bot may not enter is explained instead of left silent', () => {
    for (const missing of [P.ViewChannel, P.Connect, P.Speak]) {
        for (const command of perms.JOIN_COMMANDS) {
            const result = perms.checkCommand(call({ voice: NORMAL & ~missing, command, sub: 'play' }));
            assert.equal(result.key, 'VOICE_NO_ACCESS', command);
            assert.match(i18n.t('g', result.key, result.vars), /<#v1>/);
        }
    }
    assert.equal(perms.checkCommand(call({ full: true })).key, 'VOICE_ROOM_FULL');
});

test('servers where the bot is still Administrator work as before', () => {
    assert.equal(perms.checkCommand(call({ voice: P.Administrator, full: true })).allowed, true);
    assert.equal(perms.canPostCard(call({ text: P.Administrator })), true);
});

test('the check stays out of the way when it does not apply', () => {
    const closed = { voice: 0n };
    assert.equal(perms.checkCommand(call({ ...closed, command: 'gqueue' })).allowed, true);
    assert.equal(perms.checkCommand(call({ ...closed, command: 'gfav', sub: 'list' })).allowed, true);
    assert.equal(perms.checkCommand(call(closed), { voiceId: 'v2' }).allowed, true, 'already playing in another room');
    assert.equal(perms.checkCommand(call({ ...closed, inVoice: false })).allowed, true, 'the command says to join a room');
    assert.equal(perms.checkCommand(call({ ...closed, me: null })).allowed, true, 'unknown permissions');
});

test('a channel that cannot take the player card is noticed', () => {
    assert.equal(perms.canPostCard(call({ text: NORMAL & ~P.SendMessages })), false);
    assert.equal(perms.canPostCard(call({ text: NORMAL & ~P.EmbedLinks })), false);
    assert.equal(perms.canPostCard(call({ text: NORMAL & ~P.SendMessagesInThreads, thread: true })), false);
});
