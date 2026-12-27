const { EmbedBuilder, escapeMarkdown } = require('discord.js');
const i18n = require('./i18nHelper');

/**
 * Sends lyrics for the current song. When the lyrics carry timestamps, the message follows the song
 * line by line and turns into the full text once the song is over.
 */
const MIN_EDIT_INTERVAL_MS = 2500; // stays well inside Discord's edit rate limit
const LEAD_MS = 500;               // an edit takes a moment to show up
const MAX_RUN_MS = 14 * 60 * 1000; // interaction tokens expire after 15 minutes
const LINES_BEFORE = 2;
const LINES_AFTER = 4;
const MAX_PER_GUILD = 3;

const running = new Map(); // `${guildId}:${userId}` -> stop()

/** Index of the line being sung at positionMs, or -1 before the first one. */
function lineAt(lines, positionMs) {
    let index = -1;
    for (let i = 0; i < lines.length && lines[i].timeMs <= positionMs; i++) index = i;
    return index;
}

function renderWindow(lines, index) {
    const from = Math.max(0, index - LINES_BEFORE);
    const to = Math.min(lines.length, Math.max(index, 0) + LINES_AFTER + 1);
    return lines.slice(from, to).map((line, i) => {
        const text = escapeMarkdown(line.text) || '♪';
        return from + i === index ? `**▶ ${text}**` : text;
    }).join('\n');
}

/**
 * Drives the edits. edit(description, isFinal) must return a promise; a rejection stops the run.
 */
function follow({ player, track, lines, edit, onStop = () => {}, minIntervalMs = MIN_EDIT_INTERVAL_MS }) {
    const startedAt = Date.now();
    let shown = null;
    let timer = null;
    let stopped = false;

    const stop = (finalEdit = true) => {
        if (stopped) return;
        stopped = true;
        clearTimeout(timer);
        onStop();
        if (finalEdit) Promise.resolve(edit(null, true)).catch(() => {});
    };

    const schedule = (ms) => {
        timer = setTimeout(tick, ms);
        if (timer.unref) timer.unref();
    };

    const tick = async () => {
        if (stopped) return;
        if (player._destroyed || player.queue.current !== track || Date.now() - startedAt > MAX_RUN_MS) return stop();
        const index = lineAt(lines, player.position + LEAD_MS);
        if (index !== shown) {
            shown = index;
            try {
                await edit(renderWindow(lines, index), false);
            } catch {
                return stop(false); // message deleted, or no longer editable
            }
            return schedule(minIntervalMs);
        }
        const next = lines[index + 1];
        const wait = next && !player.paused ? next.timeMs - LEAD_MS - player.position : 1000;
        schedule(Math.min(1000, Math.max(100, wait)));
    };

    schedule(0);
    return stop;
}

async function sendLyrics(interaction, player, track, data, { ephemeral = false } = {}) {
    const guildId = interaction.guildId;
    const fullText = data.lyrics.length > 4000 ? data.lyrics.slice(0, 3995) + '...' : data.lyrics;
    const embedFor = (description) => new EmbedBuilder()
        .setColor('#FF69B4')
        .setTitle(i18n.t(guildId, 'LYRICS_TITLE', { title: data.title || track.title }).slice(0, 256))
        .setDescription(description)
        .setFooter({ text: i18n.t(guildId, 'LYRICS_SOURCE', { source: data.source }) });

    const synced = data.synced && data.synced.length > 0 ? data.synced : null;
    const key = `${guildId}:${interaction.user.id}`;
    const inGuild = [...running.keys()].filter(k => k.startsWith(`${guildId}:`) && k !== key).length;
    const live = Boolean(synced) && inGuild < MAX_PER_GUILD;

    const message = await interaction.followUp({
        embeds: [embedFor(live ? renderWindow(synced, lineAt(synced, player.position + LEAD_MS)) : fullText)],
        ...(ephemeral ? { flags: 64 } : {})
    });
    if (!live) return message;

    running.get(key)?.(); // asking again replaces the previous live message
    const stop = follow({
        player,
        track,
        lines: synced,
        edit: (text, isFinal) => interaction.webhook.editMessage(message.id, { embeds: [embedFor(isFinal ? fullText : text)] }),
        onStop: () => { if (running.get(key) === stop) running.delete(key); }
    });
    running.set(key, stop);
    return message;
}

module.exports = { sendLyrics, follow, lineAt, renderWindow };
