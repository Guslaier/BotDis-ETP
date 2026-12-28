const { PermissionFlagsBits: P } = require('discord.js');

/**
 * What the bot asks for when it is invited, and what to tell people when a room does not give it.
 * It never asks for Administrator, so private channels must let the bot in themselves.
 */
const INVITE_PERMISSIONS = [
    P.ViewChannel,
    P.SendMessages,          // the player card
    P.SendMessagesInThreads,
    P.EmbedLinks,
    P.ReadMessageHistory,    // /gcleancard looks up old cards
    P.Connect,
    P.Speak
].reduce((all, bit) => all | bit, 0n).toString();

/** Commands that can bring the bot into a voice channel. */
const JOIN_COMMANDS = new Set(['gplay', 'gplaylist', 'gskipplay', 'gfav']);

const ALLOWED = { allowed: true };

function inviteUrl(clientId) {
    return `https://discord.com/oauth2/authorize?client_id=${clientId}&permissions=${INVITE_PERMISSIONS}&scope=bot%20applications.commands`;
}

function permissionsIn(channel, guild) {
    const me = guild?.members?.me;
    return me && channel?.permissionsFor ? channel.permissionsFor(me) : null;
}

/**
 * Can the bot join the caller's voice channel and be heard there? Unknown counts as yes.
 * @returns {{ allowed: boolean, key?: string, vars?: object }} key is an i18n key
 */
function checkVoice(interaction, player) {
    const channel = interaction.member?.voice?.channel;
    // Already in a room: the command plays there and does not move the bot.
    if (!channel || (player && !player._destroyed)) return ALLOWED;
    const perms = permissionsIn(channel, interaction.guild);
    if (!perms) return ALLOWED;
    if (!perms.has([P.ViewChannel, P.Connect, P.Speak])) {
        return { allowed: false, key: 'VOICE_NO_ACCESS', vars: { channel: `<#${channel.id}>` } };
    }
    if (channel.full && !perms.has(P.MoveMembers)) {
        return { allowed: false, key: 'VOICE_ROOM_FULL', vars: { channel: `<#${channel.id}>` } };
    }
    return ALLOWED;
}

function checkCommand(interaction, player) {
    if (!JOIN_COMMANDS.has(interaction.commandName)) return ALLOWED;
    if (interaction.commandName === 'gfav' && interaction.options?.getSubcommand?.(false) !== 'play') return ALLOWED;
    return checkVoice(interaction, player);
}

/** Slash replies work everywhere, but the player card is a normal message and needs its own permissions. */
function canPostCard(interaction) {
    const channel = interaction.channel || interaction.guild?.channels?.cache?.get(interaction.channelId);
    const perms = permissionsIn(channel, interaction.guild);
    if (!perms) return true;
    const send = channel.isThread?.() ? P.SendMessagesInThreads : P.SendMessages;
    return perms.has([P.ViewChannel, send, P.EmbedLinks]);
}

module.exports = { INVITE_PERMISSIONS, JOIN_COMMANDS, inviteUrl, checkVoice, checkCommand, canPostCard };
