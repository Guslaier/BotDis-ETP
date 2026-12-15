const subscriptionManager = require('../billing/subscriptionManager');
const youtubeCircuit = require('./youtubeCircuit');

const MAX_ANCHORS = 8;
const MAX_LIKED_AUTOPLAY = 6;
const MAX_SKIPPED = 15;
const MAX_PLAYED_HISTORY = 100;
const MAX_RECENT_ARTISTS = 6;
const MAX_POOL_ANCHORS = 6;
const ANCHOR_POOL_TTL_MS = 20 * 60 * 1000;
const MIN_TRACK_DURATION_SEC = 75;
const DEFAULT_MAX_DURATION_SEC = 600;
const LONG_ANCHOR_MAX_DURATION_SEC = 1200;

const THAI_CHAR_RE = /[\u0E00-\u0E7F]/;
const SONG_PREFIX_RE = /^\u0e40\u0e1e\u0e25\u0e07\s+/i;
const YT_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const YT_URL_ID_RE = /(?:v=|\/embed\/|\/17\/|\/v\/|youtu\.be\/|\/shorts\/)([a-zA-Z0-9_-]{11})/;

const LABEL_JOHNNY_MUSIC = '\u0e08\u0e2d\u0e19\u0e19\u0e35\u0e48\u0e21\u0e34\u0e27\u0e2a\u0e34\u0e04';
const LABEL_BANGOERN = '\u0e1a\u0e31\u0e07\u0e40\u0e2d\u0e34\u0e0d';
const LABEL_SERNG = '\u0e40\u0e0b\u0e34\u0e49\u0e07';
const LABEL_THAIBAN = '\u0e44\u0e17\u0e1a\u0e49\u0e32\u0e19';
const LABEL_THAIBAN_UNIVERSE = '\u0e08\u0e31\u0e01\u0e23\u0e27\u0e32\u0e25\u0e44\u0e17\u0e1a\u0e49\u0e32\u0e19';

const KNOWN_LABELS = new Set([
    'genelab', 'gmm grammy', 'gmm music', 'boxx music', 'whattheduck', 'smallroom',
    'officialwhitemusic', 'white music', 'spicydisc', 'loveis', 'loveis+',
    'wayfer records', 'muzik move', 'kicks records', 'rsiam', 'rsfriends',
    'high cloud entertainment', 'yupp', 'hypetrain', 'home run music', 'tissued',
    'rats records', 'sanamluang music', 'me records', 'genie records', 'genierock',
    'werecords', LABEL_JOHNNY_MUSIC, `${LABEL_BANGOERN} music`, LABEL_BANGOERN,
    `${LABEL_SERNG} music`, LABEL_SERNG, LABEL_THAIBAN, LABEL_THAIBAN_UNIVERSE,
    'sony music', 'warner music', 'universal music', 'avex', 'the first take',
    '1thek', 'hybe labels', 'smtown', 'jyp entertainment', 'yg entertainment',
    'stone music', 'monstercat', 'nocopyrightsounds', 'ncs', 'trap nation',
    'proximity', 'mrsuicidesheep', 'colors', 'vevo', 'rhino', 'atlantic records',
    'columbia records', 'republic records', 'interscope', 'def jam', 'lantis',
    'aniplex', 'toho animation', 'pony canyon', 'king records', 'victor entertainment',
    'bighit'
]);

const JUNK_PART_RE = /^(?:official\s*(?:mv|music\s*video|video|audio|lyric\s*video|lyric\s*audio|visualizer)?|mv|audio|lyrics?|live|music|from\s*story(?:\s*.*)?)$/i;
const DECORATION_BRACKETS_RE = /\[[^\]]*\]|\([^)]*\)|\u3010[^\u3011]*\u3011|\u300c[^\u300d]*\u300d|\u300e[^\u300f]*\u300f/g;
const NOISE_WORDS_RE = /\b(?:official\s*(?:music\s*video|lyric\s*video|lyric\s*audio|visualizer|video|audio|mv)|music\s*video|lyric\s*video|lyric\s*audio|lyrics?|mv|audio|4k|hd|remaster(?:ed)?)\b/gi;
const HASHTAG_RE = /(?:^|\s)#[^\s#]+/g;
const COLLAB_SPLIT_RE = /\s*,\s*|\s+(?:feat\.?|ft\.?|x|&|and)\s+|\s*(?:feat\.?|ft\.?)\.?\s*/i;
const COLLAB_DETECT_RE = /\s+(?:feat\.?|ft\.?|x)\s+|\s*(?:feat\.?|ft\.?)\.?/i;

const VIBE_PATTERNS = {
    remix_mod: /\b(?:sped\s*up|slowed|reverb|nightcore|8d\s*audio|bass\s*boosted|mashup|dj\s*remix|remix|bootleg|nonstop|megamix|daycore)\b/i,
    live: /\b(?:live\s*(?:at|in|from|session|version|performance)?|concert|festival|fancam|in\s*my\s*room|the\s*first\s*take|mtv\s*unplugged|tiny\s*desk)\b/i,
    cover_karaoke: /\b(?:cover|karaoke|instrumental|backing\s*track|piano\s*version|guitar\s*cover|fingerstyle|drum\s*cover|tutorial)\b|\u0e04\u0e32\u0e23\u0e32\u0e42\u0e2d\u0e40\u0e01\u0e30|\u0e04\u0e31\u0e1f\u0e40\u0e27\u0e2d\u0e23\u0e4c/i,
    compilation: /\b(?:full\s*album|compilation|1\s*hour|2\s*hours|hours?\s*mix|mixtape|medley|playlist)\b|\u0e23\u0e27\u0e21\u0e40\u0e1e\u0e25\u0e07|\u0e1f\u0e31\u0e07\u0e22\u0e32\u0e27|\u0e15\u0e48\u0e2d\u0e40\u0e19\u0e37\u0e48\u0e2d\u0e07/i,
    non_music: /\b(?:podcast|interview|behind\s*the\s*scenes|making\s*of|vlog|trailer|teaser|reaction|review|#shorts)\b|\u0e2a\u0e31\u0e21\u0e20\u0e32\u0e29\u0e13\u0e4c|\u0e40\u0e1a\u0e37\u0e49\u0e2d\u0e07\u0e2b\u0e25\u0e31\u0e07|\u0e15\u0e2d\u0e19\u0e17\u0e35\u0e48\s*\d+/i
};

const SCRIPT_PATTERNS = {
    thai: /[\u0E00-\u0E7F]/g,
    japanese: /[\u3040-\u30FF]/g,
    korean: /[\uAC00-\uD7AF\u1100-\u11FF]/g,
    cjk: /[\u4E00-\u9FFF]/g,
    cyrillic: /[\u0400-\u04FF]/g,
    arabic: /[\u0600-\u06FF]/g,
    devanagari: /[\u0900-\u097F]/g,
    vietnamese: /[\u0102\u0103\u0110\u0111\u0128\u0129\u0168\u0169\u01A0\u01A1\u01AF\u01B0\u1EA0-\u1EF9]/g,
    latin: /[A-Za-z]/g
};

/**
 * Extracts an 11-character YouTube video ID from a track object.
 */
function extractVideoId(track) {
    if (!track) return null;
    const source = (track.realSource || '').toLowerCase();
    const uri = track.uri || '';
    const isNonYouTube = source.includes('soundcloud') || source.includes('spotify')
        || uri.includes('soundcloud.com') || uri.includes('spotify.com');

    if (!isNonYouTube && track.identifier && YT_ID_RE.test(track.identifier)) {
        return track.identifier;
    }
    const match = uri.match(YT_URL_ID_RE);
    return match ? match[1] : null;
}

/**
 * Normalizes a channel or author name by removing platform suffixes.
 */
function cleanChannelName(author) {
    if (!author || typeof author !== 'string') return '';
    const cleaned = author
        .toLowerCase()
        .replace(/\s*[-_]\s*topic$/i, '')
        .replace(/\b(?:official|channel|vevo|tv)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (!cleaned || cleaned === 'unknown artist' || cleaned === 'various artists') {
        return '';
    }
    return cleaned;
}

/**
 * Checks whether a channel or tag name matches a known music label or aggregator.
 */
function isLabelChannel(author) {
    if (!author || typeof author !== 'string') return false;
    const rawLower = author.toLowerCase().replace(/\|/g, ' ').replace(/\s+/g, ' ').trim();
    const cleaned = cleanChannelName(rawLower);
    const normalized = rawLower.replace(/\s+music$/i, '').trim();

    for (const label of KNOWN_LABELS) {
        if (cleaned === label || rawLower === label || normalized === label) {
            return true;
        }
        if (label.length >= 4 && (rawLower.includes(label) || cleaned.includes(label))) {
            return true;
        }
    }
    return false;
}

/**
 * Removes bracketed metadata, hashtags, and video-format noise while preserving Unicode scripts.
 */
function stripTitleDecorations(title) {
    if (!title || typeof title !== 'string') return '';
    return title
        .replace(DECORATION_BRACKETS_RE, ' ')
        .replace(HASHTAG_RE, ' ')
        .replace(NOISE_WORDS_RE, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Splits an artist string into its primary artist and all credited collaborators.
 */
function stripCollaborators(artistStr) {
    if (!artistStr || typeof artistStr !== 'string') {
        return { primary: '', all: [] };
    }
    const normalized = artistStr.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!normalized) return { primary: '', all: [] };

    const parts = normalized
        .split(COLLAB_SPLIT_RE)
        .map(p => p.replace(/^[:\s]+|[:\s]+$/g, '').trim())
        .filter(p => p.length >= 2 && !isLabelChannel(p));

    if (parts.length === 0) {
        return { primary: normalized, all: [normalized] };
    }
    return { primary: parts[0], all: [...new Set(parts)] };
}

function splitTitleSegments(cleanedTitle) {
    if (!cleanedTitle) return [];
    const spacedParts = cleanedTitle.split(/\s+(?:[-–—|:]|\/\/)\s+/).map(p => p.trim()).filter(Boolean);
    if (spacedParts.length >= 2) return spacedParts;

    const compactParts = cleanedTitle.split(/\s*[-–—|]\s*/).map(p => p.trim()).filter(Boolean);
    if (compactParts.length >= 2 && compactParts.every(p => p.length > 2 || THAI_CHAR_RE.test(p))) {
        return compactParts;
    }
    return [cleanedTitle];
}

function normalizeForComparison(text) {
    return (text || '')
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function resolvePairOrder(left, right, channel) {
    if (channel) {
        const compactLeft = normalizeForComparison(left).replace(/\s+/g, '');
        const compactRight = normalizeForComparison(right).replace(/\s+/g, '');
        const compactChan = normalizeForComparison(channel).replace(/\s+/g, '');
        const leftMatches = compactChan.length >= 3 && (compactLeft.includes(compactChan) || compactChan.includes(compactLeft));
        const rightMatches = compactChan.length >= 3 && (compactRight.includes(compactChan) || compactChan.includes(compactRight));

        if (leftMatches && !rightMatches) return { rawArtist: left, rawSong: right };
        if (rightMatches && !leftMatches) return { rawArtist: right, rawSong: left };
    }

    if (SONG_PREFIX_RE.test(left)) {
        return { rawArtist: right, rawSong: left.replace(SONG_PREFIX_RE, '').trim() };
    }

    const leftHasThai = THAI_CHAR_RE.test(left);
    const rightHasThai = THAI_CHAR_RE.test(right);
    if (!leftHasThai && rightHasThai) {
        return { rawArtist: left, rawSong: right };
    }

    const leftHasCollab = COLLAB_DETECT_RE.test(left);
    const rightHasCollab = COLLAB_DETECT_RE.test(right);
    if (leftHasCollab && !rightHasCollab) return { rawArtist: left, rawSong: right };
    if (rightHasCollab && !leftHasCollab) return { rawArtist: right, rawSong: left };

    if (leftHasThai) {
        return { rawArtist: right, rawSong: left };
    }
    return { rawArtist: left, rawSong: right };
}

function buildCanonicalTitle(songStr) {
    return (songStr || '')
        .toLowerCase()
        .replace(SONG_PREFIX_RE, '')
        .replace(COLLAB_SPLIT_RE, ' ')
        .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Extracts normalized artist, label, canonical song title, and token profile from a track.
 */
function parseTrackIdentity(track) {
    if (!track) {
        return { artist: '', artists: [], label: '', canonicalTitle: '', channel: '', titleTokens: [] };
    }

    const channel = cleanChannelName(track.author);
    let label = isLabelChannel(track.author) ? channel : '';
    const cleanedTitle = stripTitleDecorations(track.title || '');
    const rawParts = splitTitleSegments(cleanedTitle);

    const contentParts = [];
    for (const part of rawParts) {
        const trimmed = part.replace(/^[:\-\s]+|[:\-\s]+$/g, '').trim();
        if (!trimmed || JUNK_PART_RE.test(trimmed)) continue;
        if (isLabelChannel(trimmed)) {
            if (!label) label = trimmed.toLowerCase().replace(/\|/g, ' ').replace(/\s+/g, ' ').trim();
            continue;
        }
        // Handle trailing "Artist & Studio" or "Song - Artist Label" sub-segments
        const labelTail = trimmed.split(/\s*:\s*/);
        if (labelTail.length >= 2 && isLabelChannel(labelTail[labelTail.length - 1])) {
            if (!label) label = labelTail[labelTail.length - 1].toLowerCase().replace(/\|/g, ' ').trim();
            contentParts.push(labelTail.slice(0, -1).join(' ').trim());
            continue;
        }
        contentParts.push(trimmed);
    }

    let rawArtist = '';
    let rawSong = cleanedTitle;
    if (contentParts.length >= 2) {
        const resolved = resolvePairOrder(contentParts[0], contentParts[1], label ? '' : channel);
        rawArtist = resolved.rawArtist;
        rawSong = resolved.rawSong;
    } else if (contentParts.length === 1) {
        rawSong = contentParts[0];
        rawArtist = label ? '' : channel;
    }

    const collab = stripCollaborators(rawArtist);
    const canonicalTitle = buildCanonicalTitle(rawSong);
    const tokenBase = `${canonicalTitle} ${collab.all.join(' ')}`.trim();
    const titleTokens = [...new Set(tokenBase.split(/\s+/).filter(t => t.length >= 2))];

    return {
        artist: collab.primary,
        artists: collab.all,
        label,
        canonicalTitle,
        channel,
        titleTokens
    };
}

/**
 * Detects character script distribution and dominant language script from a track title.
 */
function detectScripts(rawTitle) {
    const cleaned = stripTitleDecorations(rawTitle || '');
    const counts = {};
    for (const [name, pattern] of Object.entries(SCRIPT_PATTERNS)) {
        const matches = cleaned.match(pattern);
        counts[name] = matches ? matches.length : 0;
    }

    if (counts.japanese > 0) {
        counts.japanese += counts.cjk;
        counts.cjk = 0;
    }

    const scripts = new Set();
    let bestNonLatin = null;
    let bestNonLatinCount = 0;

    for (const [name, count] of Object.entries(counts)) {
        if (count >= 2) scripts.add(name);
        if (name === 'latin') continue;
        const threshold = (name === 'cjk' || name === 'japanese' || name === 'korean') ? 2 : 3;
        if (count >= threshold && count > bestNonLatinCount) {
            bestNonLatin = name;
            bestNonLatinCount = count;
        }
    }

    let primary = 'unknown';
    if (bestNonLatin) {
        primary = bestNonLatin;
    } else if (counts.latin >= 2) {
        primary = 'latin';
    }

    return { primary, scripts };
}

/**
 * Detects format and mood tags such as remix/sped-up, live session, cover/karaoke, or non-music.
 */
function detectVibeTags(rawTitle) {
    const tags = new Set();
    if (!rawTitle || typeof rawTitle !== 'string') return tags;

    for (const [tag, pattern] of Object.entries(VIBE_PATTERNS)) {
        if (pattern.test(rawTitle)) {
            tags.add(tag);
        }
    }
    return tags;
}

/**
 * Session-anchored YouTube 2020 style radio engine with anti-drift scoring and skip learning.
 */
class AutoplayEngine {
    constructor(player) {
        this.player = player;
        this.anchors = [];
        this.likedAutoplay = [];
        this.skippedTracks = [];
        this.playedIds = new Set();
        this.playedTitles = new Set();
        this.recentArtists = [];
        this.anchorPools = new Map();
        this.consecutiveAutoplayCount = 0;
    }

    reset() {
        this.anchors.length = 0;
        this.likedAutoplay.length = 0;
        this.skippedTracks.length = 0;
        this.playedIds.clear();
        this.playedTitles.clear();
        this.recentArtists.length = 0;
        this.anchorPools.clear();
        this.consecutiveAutoplayCount = 0;
    }

    clear() {
        this.reset();
    }

    extractArtistName(track) {
        return parseTrackIdentity(track).artist;
    }

    _addBounded(set, value, max) {
        if (!value) return;
        if (set.has(value)) set.delete(value);
        set.add(value);
        while (set.size > max) {
            const oldest = set.values().next().value;
            set.delete(oldest);
        }
    }

    _buildTrackProfile(track, identity, hop = 0) {
        return {
            id: extractVideoId(track),
            identifier: track.identifier || '',
            uri: track.uri || '',
            title: track.title || '',
            author: track.author || '',
            duration: track.duration || 0,
            identity,
            scriptInfo: detectScripts(track.title || ''),
            vibeTags: detectVibeTags(track.title || ''),
            hop,
            addedAt: Date.now()
        };
    }

    recordTrackPlay(track) {
        if (!track) return;

        const videoId = extractVideoId(track);
        this._addBounded(this.playedIds, videoId, MAX_PLAYED_HISTORY);
        this._addBounded(this.playedIds, track.identifier, MAX_PLAYED_HISTORY);
        this._addBounded(this.playedIds, track.uri, MAX_PLAYED_HISTORY);

        const identity = parseTrackIdentity(track);
        if (identity.canonicalTitle && identity.canonicalTitle.length >= 3) {
            this._addBounded(this.playedTitles, identity.canonicalTitle, MAX_PLAYED_HISTORY);
        }

        if (identity.artist) {
            this.recentArtists.push(identity.artist);
            while (this.recentArtists.length > MAX_RECENT_ARTISTS) {
                this.recentArtists.shift();
            }
        }

        if (track.isAutoplay) {
            this.consecutiveAutoplayCount++;
            return;
        }

        // User manually requested a song: reset or pivot away from long autoplay chains
        if (this.consecutiveAutoplayCount >= 5) {
            this.anchors.length = 0;
            this.likedAutoplay.length = 0;
        } else if (this.consecutiveAutoplayCount >= 3) {
            this.likedAutoplay.length = 0;
            if (this.anchors.length > 1) {
                this.anchors.splice(0, this.anchors.length - 1);
            }
        }
        this.consecutiveAutoplayCount = 0;

        const profile = this._buildTrackProfile(track, identity, 0);
        const key = profile.id || profile.uri || profile.identifier;
        const existingIdx = this.anchors.findIndex(a => (a.id || a.uri || a.identifier) === key);
        if (existingIdx !== -1) this.anchors.splice(existingIdx, 1);

        this.anchors.push(profile);
        while (this.anchors.length > MAX_ANCHORS) {
            this.anchors.shift();
        }
    }

    recordTrackOutcome(track, playedMs, wasSkipped) {
        if (!track) return { isEarlySkip: false };

        const durationMs = track.length || (track.duration ? track.duration * 1000 : 0);
        const earlyThreshold = durationMs > 0 ? Math.min(45000, durationMs * 0.35) : 30000;
        const isEarlySkip = Boolean(wasSkipped && playedMs < earlyThreshold);

        const identity = parseTrackIdentity(track);
        const videoId = extractVideoId(track);

        if (isEarlySkip) {
            this.skippedTracks.push({
                id: videoId,
                uri: track.uri || '',
                identity,
                at: Date.now()
            });
            while (this.skippedTracks.length > MAX_SKIPPED) {
                this.skippedTracks.shift();
            }

            if (!track.isAutoplay && this.anchors.length > 1) {
                const key = videoId || track.uri || track.identifier;
                const idx = this.anchors.findIndex(a => (a.id || a.uri || a.identifier) === key);
                if (idx !== -1) this.anchors.splice(idx, 1);
            }
            return { isEarlySkip: true };
        }

        const isPositiveListen = !wasSkipped
            || (durationMs > 0 && playedMs >= durationMs * 0.5)
            || playedMs >= 60000;

        // Hard hop-1 tether: only promote hop-1 autoplay tracks so radio never chains infinitely
        if (track.isAutoplay && isPositiveListen && (track._autoplayHop || 1) === 1) {
            const likedProfile = this._buildTrackProfile(track, identity, 1);
            const key = likedProfile.id || likedProfile.uri || likedProfile.identifier;
            const existingIdx = this.likedAutoplay.findIndex(a => (a.id || a.uri || a.identifier) === key);
            if (existingIdx !== -1) this.likedAutoplay.splice(existingIdx, 1);

            this.likedAutoplay.push(likedProfile);
            while (this.likedAutoplay.length > MAX_LIKED_AUTOPLAY) {
                this.likedAutoplay.shift();
            }
        }

        return { isEarlySkip: false };
    }

    buildSessionProfile() {
        const scriptWeights = new Map();
        const allowedVibes = new Set();
        const preferredLabels = new Set();
        const anchorArtists = new Set();
        const anchorChannels = new Set();
        const durations = [];

        const anchorCount = this.anchors.length;
        for (let i = 0; i < anchorCount; i++) {
            const anchor = this.anchors[i];
            const recency = anchorCount - 1 - i;
            const weight = Math.pow(0.8, recency);

            for (const script of anchor.scriptInfo.scripts) {
                scriptWeights.set(script, (scriptWeights.get(script) || 0) + weight);
            }
            for (const vibe of anchor.vibeTags) {
                allowedVibes.add(vibe);
            }
            if (anchor.identity.label) preferredLabels.add(anchor.identity.label);
            for (const artist of anchor.identity.artists) anchorArtists.add(artist);
            if (anchor.identity.channel && !anchor.identity.label) {
                anchorChannels.add(anchor.identity.channel);
            }
            if (anchor.duration > 0) durations.push(anchor.duration);
        }

        for (const liked of this.likedAutoplay) {
            for (const script of liked.scriptInfo.scripts) {
                scriptWeights.set(script, (scriptWeights.get(script) || 0) + 0.35);
            }
            if (liked.identity.label) preferredLabels.add(liked.identity.label);
        }

        let dominantScript = 'unknown';
        let bestScriptWeight = 0;
        for (const [script, weight] of scriptWeights.entries()) {
            const adjusted = script === 'latin' ? weight * 0.85 : weight;
            if (adjusted > bestScriptWeight) {
                bestScriptWeight = adjusted;
                dominantScript = script;
            }
        }

        durations.sort((a, b) => a - b);
        const medianDuration = durations.length > 0 ? durations[Math.floor(durations.length / 2)] : 240;
        const longCount = durations.filter(d => d > DEFAULT_MAX_DURATION_SEC).length;
        const hasLongAnchors = durations.length > 0 && longCount >= Math.ceil(durations.length / 2);

        const skippedArtists = new Set();
        const skippedChannels = new Set();
        for (const skipped of this.skippedTracks) {
            for (const artist of skipped.identity.artists) {
                if (!anchorArtists.has(artist)) skippedArtists.add(artist);
            }
            if (skipped.identity.channel && !skipped.identity.label && !anchorChannels.has(skipped.identity.channel)) {
                skippedChannels.add(skipped.identity.channel);
            }
        }

        return {
            scriptWeights,
            dominantScript,
            allowedVibes,
            preferredLabels,
            medianDuration,
            hasLongAnchors,
            skippedArtists,
            skippedChannels
        };
    }

    _isTrackSkipped(track) {
        const videoId = extractVideoId(track);
        return this.skippedTracks.some(s => (videoId && s.id === videoId) || (track.uri && s.uri === track.uri));
    }

    _selectActiveAnchors(fallbackTrack) {
        const weights = [1.0, 0.78, 0.6];
        const selected = [];
        const seenIds = new Set();

        for (let i = this.anchors.length - 1; i >= 0 && selected.length < 3; i--) {
            const anchor = this.anchors[i];
            if (!anchor.id || seenIds.has(anchor.id)) continue;
            seenIds.add(anchor.id);
            selected.push({
                id: anchor.id,
                weight: weights[selected.length],
                hop: 0
            });
        }

        if (selected.length === 0) {
            for (const liked of this.likedAutoplay) {
                if (!liked.id || seenIds.has(liked.id)) continue;
                seenIds.add(liked.id);
                selected.push({ id: liked.id, weight: 0.9, hop: 0 });
                if (selected.length >= 2) break;
            }
        }

        if (selected.length === 0 && fallbackTrack && !this._isTrackSkipped(fallbackTrack)) {
            const fallbackId = extractVideoId(fallbackTrack);
            if (fallbackId) {
                selected.push({ id: fallbackId, weight: 1.0, hop: 0 });
            }
        }

        return selected;
    }

    _getPoolEntry(videoId) {
        const existing = this.anchorPools.get(videoId);
        if (existing && (Date.now() - existing.fetchedAt < ANCHOR_POOL_TTL_MS)) {
            this.anchorPools.delete(videoId);
            this.anchorPools.set(videoId, existing);
            return existing;
        }
        if (existing) this.anchorPools.delete(videoId);
        return null;
    }

    _savePoolEntry(videoId, patch) {
        const current = this.anchorPools.get(videoId) || {
            fetchedAt: Date.now(),
            rdTracks: null,
            rdamvmTracks: null
        };
        const updated = {
            ...current,
            ...patch,
            fetchedAt: Date.now()
        };
        if (this.anchorPools.has(videoId)) this.anchorPools.delete(videoId);
        this.anchorPools.set(videoId, updated);
        while (this.anchorPools.size > MAX_POOL_ANCHORS) {
            const oldest = this.anchorPools.keys().next().value;
            this.anchorPools.delete(oldest);
        }
        return updated;
    }

    _countFreshInPools(poolAnchors, lastTrack, maxDuration) {
        const seen = new Set();
        for (const anchor of poolAnchors) {
            const pool = this._getPoolEntry(anchor.id);
            if (!pool) continue;
            const lists = [pool.rdTracks || [], pool.rdamvmTracks || []];
            for (const list of lists) {
                for (const t of list) {
                    const key = extractVideoId(t) || t?.identifier || t?.uri;
                    if (!key || seen.has(key)) continue;
                    if (this._isFreshCandidate(t, lastTrack, maxDuration)) {
                        seen.add(key);
                    }
                }
            }
        }
        return seen.size;
    }

    async _ensureAnchorPools(activeAnchors, requester, lastTrack, maxDuration) {
        if (youtubeCircuit.isOpen() || activeAnchors.length === 0) {
            return activeAnchors;
        }

        let budget = 2;
        const poolAnchors = [...activeAnchors];

        for (const anchor of activeAnchors) {
            if (budget <= 0) break;
            const pool = this._getPoolEntry(anchor.id);
            if (pool && Array.isArray(pool.rdTracks)) continue;

            const radioUrl = `https://www.youtube.com/watch?v=${anchor.id}&list=RD${anchor.id}`;
            const res = await this.player.manager.search(radioUrl, {
                requester,
                forcePlaylist: true,
                limit: 30
            });
            this._savePoolEntry(anchor.id, { rdTracks: (res && res.tracks) ? res.tracks : [] });
            budget--;
        }

        const primary = activeAnchors[0];
        const primaryPool = primary ? this._getPoolEntry(primary.id) : null;
        const freshCount = this._countFreshInPools(poolAnchors, lastTrack, maxDuration);

        if (primary && budget > 0 && (!primaryPool || !Array.isArray(primaryPool.rdamvmTracks))
            && (activeAnchors.length === 1 || freshCount < 8)) {
            const musicUrl = `https://music.youtube.com/watch?v=${primary.id}&list=RDAMVM${primary.id}`;
            const res = await this.player.manager.search(musicUrl, {
                requester,
                forcePlaylist: true,
                limit: 25
            });
            this._savePoolEntry(primary.id, { rdamvmTracks: (res && res.tracks) ? res.tracks : [] });
            budget--;
        }

        // Controlled 1-hop expansion from unskipped liked autoplay track only if primary pools are nearly exhausted
        const updatedFresh = this._countFreshInPools(poolAnchors, lastTrack, maxDuration);
        if (updatedFresh < 5 && budget > 0 && this.likedAutoplay.length > 0) {
            for (let i = this.likedAutoplay.length - 1; i >= 0; i--) {
                const liked = this.likedAutoplay[i];
                if (!liked.id || poolAnchors.some(a => a.id === liked.id)) continue;

                let pool = this._getPoolEntry(liked.id);
                if (!pool || !Array.isArray(pool.rdTracks)) {
                    const url = `https://www.youtube.com/watch?v=${liked.id}&list=RD${liked.id}`;
                    const res = await this.player.manager.search(url, {
                        requester,
                        forcePlaylist: true,
                        limit: 20
                    });
                    pool = this._savePoolEntry(liked.id, { rdTracks: (res && res.tracks) ? res.tracks : [] });
                    budget--;
                }
                if (pool.rdTracks && pool.rdTracks.length > 0) {
                    poolAnchors.push({ id: liked.id, weight: 0.45, hop: 1 });
                }
                break;
            }
        }

        return poolAnchors;
    }

    _isFreshCandidate(track, lastTrack, maxDuration, precomputedIdentity = null) {
        if (!track || track.isStream) return false;
        if (track.duration > 0 && track.duration < MIN_TRACK_DURATION_SEC) return false;
        if (track.duration > maxDuration) return false;

        const videoId = extractVideoId(track);
        const lastVideoId = extractVideoId(lastTrack);
        if (lastTrack) {
            if (videoId && lastVideoId && videoId === lastVideoId) return false;
            if (track.identifier && track.identifier === lastTrack.identifier) return false;
            if (track.uri && track.uri === lastTrack.uri) return false;
        }

        if (videoId && this.playedIds.has(videoId)) return false;
        if (track.identifier && this.playedIds.has(track.identifier)) return false;
        if (track.uri && this.playedIds.has(track.uri)) return false;

        const identity = precomputedIdentity || parseTrackIdentity(track);
        if (identity.canonicalTitle && identity.canonicalTitle.length >= 3 && this.playedTitles.has(identity.canonicalTitle)) {
            return false;
        }

        if (this.player.queue && this.player.queue.some(q => {
            if (!q) return false;
            const qId = extractVideoId(q);
            if (videoId && qId && videoId === qId) return true;
            if (q.identifier && track.identifier && q.identifier === track.identifier) return true;
            if (q.uri && track.uri && q.uri === track.uri) return true;
            if (identity.canonicalTitle && identity.canonicalTitle.length >= 3) {
                const qIdentity = parseTrackIdentity(q);
                if (qIdentity.canonicalTitle === identity.canonicalTitle) return true;
            }
            return false;
        })) {
            return false;
        }

        return true;
    }

    _scoreCandidateEntry(entry, profile) {
        const { track, identity, baseRankScore, sourceCount, minHop } = entry;
        let score = Math.min(48, baseRankScore);

        score += (sourceCount - 1) * 22;
        if (minHop === 1) score += 12;

        // Script / Language affinity
        const scriptInfo = detectScripts(track.title || '');
        if (profile.dominantScript !== 'unknown') {
            if (scriptInfo.primary === profile.dominantScript) {
                score += 24;
            } else if (scriptInfo.primary !== 'unknown' && scriptInfo.primary !== 'latin') {
                if ((profile.scriptWeights.get(scriptInfo.primary) || 0) > 0) {
                    score += 10;
                } else {
                    score -= 60;
                }
            } else if (scriptInfo.primary === 'latin' && profile.dominantScript !== 'latin') {
                score -= 6;
            }
        }

        // Vibe / Format guard
        const vibeTags = detectVibeTags(track.title || '');
        if (vibeTags.has('non_music')) score -= 80;
        if (vibeTags.has('compilation')) score -= 60;
        for (const tag of ['remix_mod', 'live', 'cover_karaoke']) {
            if (!vibeTags.has(tag)) continue;
            score += profile.allowedVibes.has(tag) ? 12 : -35;
        }

        // Soft artist cooldown across main and featured artists
        const lastIdx = this.recentArtists.length - 1;
        let artistPenalty = 0;
        const candidateArtists = identity.artists.length > 0 ? identity.artists : (identity.artist ? [identity.artist] : []);
        for (const artist of candidateArtists) {
            if (lastIdx >= 0 && this.recentArtists[lastIdx] === artist) {
                artistPenalty = Math.max(artistPenalty, 32);
            } else if (lastIdx >= 1 && this.recentArtists[lastIdx - 1] === artist) {
                artistPenalty = Math.max(artistPenalty, 16);
            } else if (lastIdx >= 2 && this.recentArtists[lastIdx - 2] === artist) {
                artistPenalty = Math.max(artistPenalty, 7);
            }
        }
        score -= artistPenalty;

        // Same label / music scene bonus when diversifying artist
        if (identity.label && profile.preferredLabels.has(identity.label) && artistPenalty < 32) {
            score += 10;
        }

        // Duration consistency
        if (track.duration > 0 && profile.medianDuration > 0) {
            if (track.duration >= profile.medianDuration * 0.55 && track.duration <= profile.medianDuration * 1.55) {
                score += 6;
            }
        }

        // Negative feedback from early skips
        const isSkippedArtist = candidateArtists.some(a => profile.skippedArtists.has(a));
        if (isSkippedArtist) {
            score -= 50;
        } else if (identity.channel && !identity.label && profile.skippedChannels.has(identity.channel)) {
            score -= 35;
        }

        return score;
    }

    _pickWeightedTopCandidate(scoredEntries) {
        if (scoredEntries.length === 0) return null;
        scoredEntries.sort((a, b) => b.score - a.score);

        const viable = scoredEntries.filter(e => e.score >= -25);
        const pool = viable.length > 0 ? viable : scoredEntries;
        const topScore = pool[0].score;
        const topSlice = pool.filter(e => e.score >= topScore - 9).slice(0, 3);

        if (topSlice.length === 1) return topSlice[0];

        const weights = topSlice.map(e => Math.exp((e.score - topScore) / 5.5));
        const total = weights.reduce((sum, w) => sum + w, 0);
        let r = Math.random() * total;
        for (let i = 0; i < topSlice.length; i++) {
            r -= weights[i];
            if (r <= 0) return topSlice[i];
        }
        return topSlice[0];
    }

    _scoreCandidates(poolAnchors, profile, lastTrack, maxDuration, directTracks = null) {
        const map = new Map();

        const addTrack = (track, rankIdx, weight, hop, maxRankPoints) => {
            const identity = parseTrackIdentity(track);
            if (!this._isFreshCandidate(track, lastTrack, maxDuration, identity)) return;

            const key = extractVideoId(track) || track.identifier || track.uri;
            if (!key) return;

            const rankPoints = Math.max(2, maxRankPoints - rankIdx) * weight;
            const existing = map.get(key);
            if (existing) {
                existing.baseRankScore += rankPoints;
                existing.sourceCount += 1;
                existing.minHop = Math.min(existing.minHop, hop);
            } else {
                map.set(key, {
                    track,
                    identity,
                    baseRankScore: rankPoints,
                    sourceCount: 1,
                    minHop: hop
                });
            }
        };

        if (Array.isArray(directTracks)) {
            directTracks.forEach((t, idx) => addTrack(t, idx, 1.0, 1, 25));
        } else {
            for (const anchor of poolAnchors) {
                const pool = this._getPoolEntry(anchor.id);
                if (!pool) continue;
                const hop = anchor.hop + 1;
                if (Array.isArray(pool.rdTracks)) {
                    pool.rdTracks.forEach((t, idx) => addTrack(t, idx, anchor.weight, hop, 30));
                }
                if (Array.isArray(pool.rdamvmTracks)) {
                    pool.rdamvmTracks.forEach((t, idx) => addTrack(t, idx, anchor.weight * 0.9, hop, 25));
                }
            }
        }

        const scored = [];
        for (const entry of map.values()) {
            entry.score = this._scoreCandidateEntry(entry, profile);
            scored.push(entry);
        }
        return this._pickWeightedTopCandidate(scored);
    }

    _buildFallbackQuery(lastTrack) {
        const latestAnchor = this.anchors.length > 0 ? this.anchors[this.anchors.length - 1] : null;
        if (latestAnchor) {
            if (latestAnchor.identity.artist) return `${latestAnchor.identity.artist} song`;
            if (latestAnchor.identity.canonicalTitle) return `${latestAnchor.identity.canonicalTitle} music`;
        }
        if (lastTrack && !this._isTrackSkipped(lastTrack)) {
            const identity = parseTrackIdentity(lastTrack);
            if (identity.artist) return `${identity.artist} song`;
            if (identity.canonicalTitle) return `${identity.canonicalTitle} music`;
        }
        return null;
    }

    async findNextTrack(lastTrack) {
        try {
            const requester = lastTrack?.requester || this.player.manager.client?.user;
            const profile = this.buildSessionProfile();
            const tierConfig = subscriptionManager.getTierConfig(this.player.guildId);
            const maxDuration = tierConfig.isSupporter
                ? (profile.hasLongAnchors ? LONG_ANCHOR_MAX_DURATION_SEC : DEFAULT_MAX_DURATION_SEC)
                : Math.min(tierConfig.maxSongDuration || DEFAULT_MAX_DURATION_SEC, DEFAULT_MAX_DURATION_SEC);

            const activeAnchors = this._selectActiveAnchors(lastTrack);
            let chosen = null;

            if (activeAnchors.length > 0 && !youtubeCircuit.isOpen()) {
                const poolAnchors = await this._ensureAnchorPools(activeAnchors, requester, lastTrack, maxDuration);
                chosen = this._scoreCandidates(poolAnchors, profile, lastTrack, maxDuration);
            }

            if (!chosen) {
                const query = this._buildFallbackQuery(lastTrack);
                if (query) {
                    console.log(`[Player:Autoplay] Fallback keyword search: "${query}"`);
                    const res = await this.player.manager.search(query, { requester });
                    if (res && Array.isArray(res.tracks) && res.tracks.length > 0) {
                        chosen = this._scoreCandidates([], profile, lastTrack, maxDuration, res.tracks);
                    }
                }
            }

            if (!chosen || !chosen.track) return null;

            const selected = chosen.track;
            selected.isAutoplay = true;
            selected._autoplayHop = chosen.minHop;
            selected._autoplaySeedId = activeAnchors[0]?.id || null;

            console.log(
                `[Player:Autoplay] Selected "${selected.title}" | score=${chosen.score.toFixed(1)} `
                + `| sources=${chosen.sourceCount} | hop=${chosen.minHop} | anchors=${activeAnchors.length} `
                + `| script=${profile.dominantScript}`
            );
            return selected;
        } catch (err) {
            console.warn('[Player:Autoplay] Selection failed:', err.message);
            return null;
        }
    }
}

module.exports = AutoplayEngine;
module.exports.extractVideoId = extractVideoId;
module.exports.cleanChannelName = cleanChannelName;
module.exports.isLabelChannel = isLabelChannel;
module.exports.stripTitleDecorations = stripTitleDecorations;
module.exports.stripCollaborators = stripCollaborators;
module.exports.parseTrackIdentity = parseTrackIdentity;
module.exports.detectScripts = detectScripts;
module.exports.detectVibeTags = detectVibeTags;
