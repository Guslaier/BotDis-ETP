const { PermissionFlagsBits } = require('discord.js');
const settingsManager = require('./settingsManager');

/**
 * Who may control playback. Two rules, shared by slash commands and card buttons:
 *   1. You must be in the bot's voice channel.
 *   2. If the server set a DJ role (/gdj), control needs that role or Manage Server. Anyone may
 *      still skip a song they requested, vote to skip the others, or do anything when alone.
 */
const CONTROL_COMMANDS = new Set([
    'gskip', 'gskipplay', 'gstop', 'gpause', 'gresume', 'gprevious', 'gseek', 'gforward', 'gbackward',
    'gclear', 'gremove', 'gmove', 'gjump', 'gshuffle', 'gloop', 'gautoplay', 'gfilter', 'gvolume'
]);

const CONTROL_BUTTONS = new Set([
    'music_shuffle', 'music_previous', 'music_backward', 'music_forward', 'music_pause_resume', 'music_skip',
    'music_loop', 'music_autoplay', 'music_stop', 'music_volume', 'vol_30', 'vol_60', 'vol_100', 'vol_130'
]);

const ALLOWED = { allowed: true };

function listenersOf(guild, voiceId) {
    const channel = guild?.channels?.cache?.get(voiceId);
    if (!channel || !channel.members) return [];
    return [...channel.members.values()].filter(m => !m.user?.bot);
}

function isDj(interaction, listeners) {
    const roleId = settingsManager.getGuildDjRole(interaction.guildId);
    // A role deleted from the server must not lock everyone out.
    if (!roleId || !interaction.guild?.roles?.cache?.has(roleId)) return true;
    const member = interaction.member;
    if (interaction.guild.ownerId === interaction.user.id) return true;
    if (member?.permissions?.has?.(PermissionFlagsBits.ManageGuild)) return true;
    if (member?.roles?.cache?.has(roleId)) return true;
    return listeners.length <= 1;
}

function voteSkip(interaction, player, listeners) {
    const track = player.queue.current;
    if (!player._skipVotes || player._skipVotes.track !== track) {
        player._skipVotes = { track, voters: new Set() };
    }
    const { voters } = player._skipVotes;
    voters.add(interaction.user.id);

    const present = new Set(listeners.map(m => m.id));
    for (const id of voters) {
        if (!present.has(id)) voters.delete(id);
    }
    const needed = Math.floor(listeners.length / 2) + 1;
    if (voters.size >= needed) {
        player._skipVotes = null;
        return ALLOWED;
    }
    return { allowed: false, key: 'SKIP_VOTE', vars: { votes: voters.size, needed }, public: true };
}

/**
 * @returns {{ allowed: boolean, key?: string, vars?: object, public?: boolean }} key is an i18n key
 */
function check(interaction, player, { skip = false, dj = true } = {}) {
    if (!player || player._destroyed || !player.voiceId) return ALLOWED;
    const channelId = interaction.member?.voice?.channelId ?? interaction.member?.voice?.channel?.id;
    if (channelId !== player.voiceId) return { allowed: false, key: 'VOICE_SAME_REQUIRED' };
    if (!dj) return ALLOWED;

    const listeners = listenersOf(interaction.guild, player.voiceId);
    if (isDj(interaction, listeners)) return ALLOWED;
    if (skip && player.queue?.current) {
        const requester = player.queue.current.requester;
        if (!player.queue.current.isAutoplay && (requester?.id || requester) === interaction.user.id) return ALLOWED;
        return voteSkip(interaction, player, listeners);
    }
    return { allowed: false, key: 'DJ_ONLY', vars: { role: `<@&${settingsManager.getGuildDjRole(interaction.guildId)}>` } };
}

function checkCommand(interaction, player) {
    const name = interaction.commandName;
    if (!CONTROL_COMMANDS.has(name)) return ALLOWED;
    // "/gvolume" with no amount only shows the current volume.
    if (name === 'gvolume' && !(interaction.options?.data?.length > 0)) return ALLOWED;
    return check(interaction, player, { skip: name === 'gskip' });
}

function checkButton(interaction, player) {
    const id = interaction.customId;
    return check(interaction, player, { skip: id === 'music_skip', dj: CONTROL_BUTTONS.has(id) });
}

module.exports = { checkCommand, checkButton, CONTROL_COMMANDS, CONTROL_BUTTONS };
