const DEFAULT_TTL_MS = 25000;
const DEFAULT_MAX = 3;

/**
 * Streams opened before they are asked for. YouTube takes several seconds to release a song's audio,
 * so the bot announces a song as soon as it is known and the node starts opening it; the play
 * request that follows claims that stream instead of starting over.
 */
class WarmStreams {
    /**
     * @param {object} opts
     * @param {(track, filter, bitrate) => Promise<import('stream').Readable>} opts.open
     */
    constructor({ open, ttlMs = DEFAULT_TTL_MS, max = DEFAULT_MAX }) {
        this.open = open;
        this.ttlMs = ttlMs;
        this.max = max;
        this.entries = new Map();
    }

    warm(track, filter = 'off', bitrate = '64k') {
        const id = track && track.identifier;
        if (!id || !track.uri || this.entries.has(id) || this.entries.size >= this.max) return false;

        const entry = { track: { ...track }, filter, bitrate, dropped: false, stream: null, timer: null };
        entry.promise = this.open(entry.track, filter, bitrate).then((stream) => {
            if (entry.dropped) {
                kill(stream);
                throw new Error('Warm stream expired');
            }
            entry.stream = stream;
            // Until it is claimed nobody else listens; a source dying here must not crash the node.
            stream.on('error', () => {});
            return stream;
        });
        entry.promise.catch(() => this._forget(id, entry));
        entry.timer = setTimeout(() => this._drop(id, entry), this.ttlMs);
        if (entry.timer.unref) entry.timer.unref();
        this.entries.set(id, entry);
        return true;
    }

    /** The stream warmed for this exact playback, or null when the caller has to open its own. */
    async claim(track, filter = 'off', bitrate = '64k') {
        const id = track && track.identifier;
        const entry = this.entries.get(id);
        if (!entry) return null;
        this._forget(id, entry);
        // A bare link is warmed before anyone knows it is a live stream, which needs another pipeline.
        if (entry.filter !== filter || entry.bitrate !== bitrate || Boolean(entry.track.isStream) !== Boolean(track.isStream)) {
            this._drop(id, entry);
            return null;
        }
        try {
            const stream = await entry.promise;
            if (stream.destroyed) return null;
            if (entry.track.realSource) track.realSource = entry.track.realSource;
            if (entry.track.fallbackUri) track.fallbackUri = entry.track.fallbackUri;
            return stream;
        } catch {
            return null;
        }
    }

    _forget(id, entry) {
        clearTimeout(entry.timer);
        if (this.entries.get(id) === entry) this.entries.delete(id);
    }

    _drop(id, entry) {
        this._forget(id, entry);
        entry.dropped = true;
        if (entry.stream) kill(entry.stream);
    }
}

function kill(stream) {
    try { stream.kill ? stream.kill() : stream.destroy(); } catch {}
}

module.exports = WarmStreams;
