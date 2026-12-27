const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const proxyManager = require('./proxyManager');

const MAX_SYNC_DRIFT_SEC = 3;

class LyricsHelper {
    constructor() {
        this.cache = new Map();
        this._binChecked = false;
        this.binPath = path.resolve(__dirname, process.platform === 'win32' ? '../../bin/yt-dlp.exe' : '../../bin/yt-dlp');
    }

    cleanTitle(rawTitle) {
        if (!rawTitle) return '';
        return rawTitle
            .replace(/\[.*?\]|\(.*?\)|【.*?】/g, ' ')
            .replace(/\b(official\s*(?:mv|music\s*video|video|audio|lyrics|visualizer)?)\b/gi, ' ')
            .replace(/\b(mv|hd|hq|audio|lyrics|lyric\s*video|remastered)\b/gi, ' ')
            .replace(/[-|/\\#~!?@$%^&*_+<>{}=]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    cleanLyrics(text) {
        if (!text) return '';
        return text
            .replace(/\[\d+:\d+(?:\.\d+)?\]\s*/g, '') // Strip LRC timestamps
            .trim();
    }

    /** Timed lines from LRC text, sorted: [{ timeMs, text }]. Empty when it has no timestamps. */
    parseLrc(lrc) {
        const lines = [];
        const offsetMs = parseInt((String(lrc || '').match(/\[offset:\s*([+-]?\d+)\s*\]/i) || [])[1], 10) || 0;
        for (const raw of String(lrc || '').split(/\r?\n/)) {
            const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
            if (stamps.length === 0) continue;
            const text = raw.replace(/\[\d+:\d+(?:\.\d+)?\]/g, '').trim();
            for (const [, min, sec] of stamps) {
                // A positive LRC offset means the lyrics should appear earlier.
                lines.push({ timeMs: Math.max(0, Math.round((Number(min) * 60 + Number(sec)) * 1000) - offsetMs), text });
            }
        }
        return lines.sort((a, b) => a.timeMs - b.timeMs);
    }

    /**
     * Timestamps only fit the recording they were made for. A music video with an intro has another
     * length, so its duration has to match, and the title has to be the same song.
     */
    _pickSynced(list, track, title) {
        const duration = track.duration || (track.length ? track.length / 1000 : 0);
        if (!duration) return null;
        const key = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
        const wanted = key(title);
        return list.find((hit) => {
            const name = key(hit.trackName || hit.name);
            return hit.syncedLyrics && name && wanted.includes(name)
                && Math.abs((hit.duration || 0) - duration) <= MAX_SYNC_DRIFT_SEC;
        }) || null;
    }

    async getLyrics(track) {
        if (!track) return null;
        const identifier = track.identifier || crypto.createHash('md5').update(track.uri || '').digest('hex').slice(0, 20);

        // 1. In-memory Cache check
        if (this.cache.has(identifier)) {
            return this.cache.get(identifier);
        }

        const rawTitle = track.title || '';
        const author = (track.author && track.author !== 'Unknown') ? track.author : '';
        const cleanTitle = this.cleanTitle(rawTitle);

        // Tier 1: Try LRCLIB API (Best for international, pop, K-pop, and major Thai hits)
        const lrcResult = await this._fetchFromLrclib(cleanTitle, author, track);
        if (lrcResult) {
            const res = {
                title: cleanTitle || rawTitle,
                artist: author,
                lyrics: this.cleanLyrics(lrcResult.text),
                synced: lrcResult.synced,
                source: 'LRCLIB Database'
            };
            this._saveCache(identifier, res);
            return res;
        }

        // Tier 2: Try YouTube Video Description (Best for Thai Hip-Hop, Indie & Official MVs)
        if (track.uri && (track.uri.includes('youtube.com') || track.uri.includes('youtu.be'))) {
            const ytResult = await this._fetchFromYouTube(track.uri);
            if (ytResult) {
                const res = {
                    title: cleanTitle || rawTitle,
                    artist: author,
                    lyrics: ytResult,
                    source: 'YouTube Official Description'
                };
                this._saveCache(identifier, res);
                return res;
            }
        }

        return null;
    }

    async _fetchFromLrclib(title, author, track) {
        const queryCandidates = [];
        if (title && author && !title.toLowerCase().includes(author.toLowerCase())) {
            queryCandidates.push(`${title} ${author}`);
        }
        if (title) {
            queryCandidates.push(title);
        }

        for (const q of queryCandidates) {
            try {
                const url = `https://lrclib.net/api/search?q=${encodeURIComponent(q.trim())}`;
                const res = await fetch(url, { 
                    headers: { 'User-Agent': 'GOOLIX-MusicBot/1.0 (Discord Audio Engine)' },
                    signal: AbortSignal.timeout(4000)
                });
                if (!res.ok) continue;
                const list = await res.json();
                if (Array.isArray(list) && list.length > 0) {
                    const timed = this._pickSynced(list, track, `${title} ${track.title || ''}`);
                    const hit = timed || list.find(x => x.plainLyrics || x.syncedLyrics);
                    if (hit) {
                        return {
                            text: hit.plainLyrics || hit.syncedLyrics,
                            synced: timed ? this.parseLrc(timed.syncedLyrics) : null
                        };
                    }
                }
            } catch {}
        }
        return null;
    }

    async _fetchFromYouTube(uri) {
        return new Promise((resolve) => {
            try {
                const args = [
                    '--js-runtimes', 'node',
                    '--dump-json',
                    '--no-playlist',
                    '--no-warnings',
                    '--socket-timeout', '6'
                ];

                const networkArgs = proxyManager.getNetworkArgs();
                if (networkArgs.length > 0) {
                    args.push(...networkArgs);
                }

                args.push(uri);

                if (!this._binChecked) {
                    this._binChecked = true;
                    if (process.platform !== 'win32' && fs.existsSync(this.binPath)) {
                        try { fs.chmodSync(this.binPath, 0o755); } catch {}
                    }
                }

                execFile(this.binPath, args, { maxBuffer: 4 * 1024 * 1024, timeout: 12000, windowsHide: true }, (err, stdout) => {
                    if (err || !stdout) return resolve(null);
                    try {
                        const j = JSON.parse(stdout);
                        const desc = j.description || '';
                        const lyrics = this._extractLyricsFromDescription(desc);
                        resolve(lyrics);
                    } catch {
                        resolve(null);
                    }
                });
            } catch (err) {
                console.error('[LyricsHelper] YouTube fetch error:', err.message);
                resolve(null);
            }
        });
    }

    _extractLyricsFromDescription(desc) {
        if (!desc) return null;
        const patterns = [
            /(?:[*_~#]*\s*เนื้อเพลง\s*[:*~_#]*|[\r\n]\s*Lyrics\s*[:\r\n])([\s\S]+)/i,
            /(?:[*_~#]*\s*(?:Music\s*Lyrics|Song\s*Lyrics)\s*[*_~#]*)([\s\S]+)/i
        ];

        for (const p of patterns) {
            const m = desc.match(p);
            if (m && m[1] && m[1].trim().length > 40) {
                let l = m[1].trim();
                // Strip common promo/social/copyright footers
                l = l.replace(/(?:ติดตามผลงาน|ติดต่องาน|Contact\s*:|Download\s*on|Available\s*on|Streaming\s*:|Follow\s*:|Spotify\s*:|Apple\s*Music\s*:|JOOX\s*:)[\s\S]*/i, '');
                if (l.trim().length > 30) {
                    return l.trim();
                }
            }
        }
        return null;
    }

    _saveCache(identifier, data) {
        if (this.cache.size > 200) {
            const firstKey = this.cache.keys().next().value;
            this.cache.delete(firstKey);
        }
        this.cache.set(identifier, data);
    }
}

module.exports = new LyricsHelper();

