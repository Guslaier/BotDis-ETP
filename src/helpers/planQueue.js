const subscriptionManager = require('../billing/subscriptionManager');
const i18n = require('./i18nHelper');

/**
 * Picks the songs of a playlist that the server's plan allows: how many, how long, and how many fit.
 * Every playlist, whichever command or button it came from, goes through here.
 * @returns {{ added: object[], tooLong: number, overLimit: boolean, queueFull: boolean }}
 */
function pick(tracks, tierConfig, limit, room) {
    const result = { added: [], tooLong: 0, overLimit: false, queueFull: false };
    for (const track of tracks) {
        if (result.added.length >= limit) {
            result.overLimit = true;
            break;
        }
        if (result.added.length >= room) {
            result.queueFull = true;
            break;
        }
        if (subscriptionManager.exceedsSongLimit(track, tierConfig)) {
            result.tooLong++;
            continue;
        }
        result.added.push(track);
    }
    return result;
}

/** Adds a playlist at the end of the queue. */
function addPlaylist(player, tracks, tierConfig, limit = tierConfig.maxPlaylistTracks) {
    const result = pick(tracks, tierConfig, limit, tierConfig.maxQueue - player.queue.length);
    for (const track of result.added) player.queue.add(track);
    return result;
}

/** Puts a playlist in front of the waiting songs. The player trims whatever no longer fits at the end. */
function addPlaylistNext(player, tracks, tierConfig) {
    const result = pick(tracks, tierConfig, tierConfig.maxPlaylistTracks, tierConfig.maxQueue);
    if (result.added.length) player.queue.unshift(...result.added);
    return result;
}

function queueFullText(guildId, tierConfig) {
    return i18n.t(guildId, tierConfig.isSupporter ? 'QUEUE_LIMIT_SUPPORTER' : 'QUEUE_LIMIT_FREE');
}

/** One line for every reason a song was left out, ready to append to the reply. */
function leftOutNotes(guildId, result, tierConfig) {
    const notes = [];
    if (result.overLimit) {
        notes.push(tierConfig.isSupporter
            ? i18n.t(guildId, 'PLAYLIST_LIMIT_WARNING', { limit: tierConfig.maxPlaylistTracks })
            : `*(${i18n.t(guildId, 'PLAYLIST_LIMIT_FREE')})*`);
    }
    if (result.tooLong > 0) notes.push(i18n.t(guildId, 'PLAYLIST_SKIPPED_30MIN', { count: result.tooLong }));
    if (result.queueFull) notes.push(`*(${queueFullText(guildId, tierConfig)})*`);
    return notes.map(note => `\n${note}`).join('');
}

module.exports = { addPlaylist, addPlaylistNext, queueFullText, leftOutNotes };
