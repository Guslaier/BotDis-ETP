const subscriptionManager = require('../billing/subscriptionManager');
const i18n = require('./i18nHelper');

/**
 * Adds several songs at once within the server's plan: songs per playlist, queue size, song length.
 * Every playlist, whichever command or button it came from, goes through here.
 * @returns {{ added: object[], tooLong: number, overLimit: boolean, queueFull: boolean }}
 */
function addPlaylist(player, tracks, tierConfig, limit = tierConfig.maxPlaylistTracks) {
    const result = { added: [], tooLong: 0, overLimit: false, queueFull: false };
    for (const track of tracks) {
        if (result.added.length >= limit) {
            result.overLimit = true;
            break;
        }
        if (player.queue.length >= tierConfig.maxQueue) {
            result.queueFull = true;
            break;
        }
        if (subscriptionManager.exceedsSongLimit(track, tierConfig)) {
            result.tooLong++;
            continue;
        }
        player.queue.add(track);
        result.added.push(track);
    }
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

module.exports = { addPlaylist, queueFullText, leftOutNotes };
