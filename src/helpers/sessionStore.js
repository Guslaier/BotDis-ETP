const fs = require('fs');
const path = require('path');

/**
 * Remembers what every room is playing, so a restart picks up where it stopped.
 * The file is rewritten every few seconds while music plays (covers crashes) and once more on a
 * clean shutdown. Sessions older than maxAgeMs are ignored: nobody expects yesterday's music.
 */
const DEFAULT_FILE = path.resolve(__dirname, '../../data/playerSessions.json');
const SAVE_INTERVAL_MS = 10000;
const MAX_PREVIOUS = 10;

function packTrack(track) {
    if (!track || !track.uri) return null;
    const requester = track.requester;
    return {
        title: track.title,
        author: track.author,
        uri: track.uri,
        realSource: track.realSource,
        identifier: track.identifier,
        length: track.length,
        duration: track.duration,
        thumbnail: track.thumbnail,
        isStream: Boolean(track.isStream),
        isAutoplay: Boolean(track.isAutoplay),
        requester: requester ? { id: requester.id || String(requester), username: requester.username } : null
    };
}

function packPlayer(player) {
    if (!player || player._destroyed || !player.connection || !player.voiceId) return null;
    const current = packTrack(player.queue.current);
    const queue = Array.from(player.queue, packTrack).filter(Boolean);
    if (!current && queue.length === 0) return null;
    return {
        guildId: player.guildId,
        voiceId: player.voiceId,
        textId: player.textId,
        cardId: player.nowPlayingMessage?.id || null,
        current,
        positionMs: Math.max(0, Math.round(player.position || 0)),
        paused: Boolean(player.paused),
        loop: player.loop,
        disableNotifications: player.disableNotifications,
        queue,
        previousTracks: (player.previousTracks || []).slice(-MAX_PREVIOUS).map(packTrack).filter(Boolean),
        autoplayState: player.autoplayEngine?.exportSession ? player.autoplayEngine.exportSession() : null
    };
}

class SessionStore {
    constructor({ file = DEFAULT_FILE, maxAgeMs = 10 * 60 * 1000 } = {}) {
        this.file = file;
        this.maxAgeMs = maxAgeMs;
        this.pending = new Map(); // loaded but not yet restored; kept so a second restart does not lose them
        this._timer = null;
        this._saving = false;
        this._closed = false;
        this._loaded = false;
        this._fileIsEmpty = false;
    }

    /** Sessions worth restoring, from the last run. */
    load() {
        this._loaded = true;
        this.pending.clear();
        try {
            const { savedAt, sessions } = JSON.parse(fs.readFileSync(this.file, 'utf8'));
            if (Array.isArray(sessions) && Date.now() - savedAt <= this.maxAgeMs) {
                for (const session of sessions) this.pending.set(session.guildId, session);
            }
        } catch {}
        return [...this.pending.values()];
    }

    /** The session was restored, or never will be. */
    settle(guildId) {
        this.pending.delete(guildId);
    }

    _capture(manager) {
        const sessions = new Map(this.pending);
        for (const player of manager.players.values()) {
            const packed = packPlayer(player);
            if (packed) sessions.set(packed.guildId, packed);
        }
        return { savedAt: Date.now(), sessions: [...sessions.values()] };
    }

    start(manager) {
        if (this._timer) return;
        this._timer = setInterval(() => { this.save(manager); }, SAVE_INTERVAL_MS);
        if (this._timer.unref) this._timer.unref();
    }

    async save(manager) {
        if (this._saving || this._closed) return;
        const snapshot = this._capture(manager);
        const isEmpty = snapshot.sessions.length === 0;
        if (isEmpty && this._fileIsEmpty) return;
        this._saving = true;
        try {
            const temp = `${this.file}.tmp`;
            await fs.promises.writeFile(temp, JSON.stringify(snapshot), 'utf8');
            if (this._closed) return;
            await fs.promises.rename(temp, this.file);
            this._fileIsEmpty = isEmpty;
        } catch (err) {
            console.error('[SessionStore] Save failed:', err.message);
        } finally {
            this._saving = false;
        }
    }

    /** Final save on shutdown; must run before the players are destroyed. */
    closeSync(manager) {
        if (this._timer) clearInterval(this._timer);
        this._timer = null;
        this._closed = true;
        if (!this._loaded) return; // stopped before reading the last run's rooms: leave them for the next start
        try {
            const temp = `${this.file}.exit.tmp`;
            fs.writeFileSync(temp, JSON.stringify(this._capture(manager)), 'utf8');
            fs.renameSync(temp, this.file);
        } catch (err) {
            console.error('[SessionStore] Final save failed:', err.message);
        }
    }
}

/**
 * Rejoins one room and carries on. Returns a reason string when the room should not come back.
 */
async function restoreSession(session, { client, manager, checkSlot }) {
    const guild = client.guilds.cache.get(session.guildId);
    if (!guild) return 'guild unavailable';
    if (manager.players.has(session.guildId)) return 'already playing again';
    const channel = guild.channels.cache.get(session.voiceId);
    if (!channel) return 'voice channel is gone';
    if (![...channel.members.values()].some(m => !m.user?.bot)) return 'nobody is listening';
    if (checkSlot && !checkSlot(session.guildId)) return 'no free slot';

    const player = manager.createPlayer({ guildId: session.guildId, textId: session.textId, voiceId: session.voiceId });
    player.loop = session.loop || 'none';
    if (session.disableNotifications !== undefined) player.disableNotifications = session.disableNotifications;
    player.previousTracks = session.previousTracks || [];
    player.queue.previous = player.previousTracks[player.previousTracks.length - 1] || null;
    // push, not add: add() would start fetching a queued song before the current one resumes.
    player.queue.push(...(session.queue || []));
    if (session.autoplayState) player.autoplayEngine.importSession(session.autoplayState, session.current);

    if (session.cardId && session.textId) {
        const textChannel = client.channels.cache.get(session.textId);
        textChannel?.messages?.delete(session.cardId).catch(() => {});
    }

    const { current } = session;
    if (!current) {
        await player.play();
        return null;
    }
    await player.playTrack(current, current.isStream ? 0 : session.positionMs);
    if (session.paused && !player._destroyed && player.queue.current === current) {
        await player.pauseWhenPlaying();
    }
    return null;
}

async function restoreAll(store, deps) {
    const sessions = store.load();
    if (sessions.length === 0) return;
    console.log(`[SessionStore] Restoring ${sessions.length} room(s) from before the restart...`);
    await Promise.all(sessions.map(async (session, i) => {
        await new Promise(resolve => setTimeout(resolve, i * 400)); // spread the joins out
        try {
            const pendingRestore = restoreSession(session, deps);
            // From here the live player (if any) is what gets saved.
            store.settle(session.guildId);
            const reason = await pendingRestore;
            console.log(`[SessionStore] Room ${session.guildId}: ${reason ? `not restored (${reason})` : `resumed at ${Math.round((session.positionMs || 0) / 1000)}s with ${session.queue.length} queued`}`);
        } catch (err) {
            console.error(`[SessionStore] Room ${session.guildId}: restore failed:`, err.message);
        }
    }));
}

module.exports = { SessionStore, restoreSession, restoreAll, packPlayer };
