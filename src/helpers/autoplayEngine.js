const subscriptionManager = require('../billing/subscriptionManager');
const youtubeCircuit = require('./youtubeCircuit');
const thailandChart = require('./thailandChart');

const MAX_ANCHORS = 8;
const MAX_LIKED_AUTOPLAY = 6;
const MAX_SKIPPED = 15;
// Each track stores up to three keys (video id, identifier, uri), so ids need more room than titles.
const MAX_PLAYED_IDS = 300;
const MAX_PLAYED_TITLES = 150;
const MAX_RECENT_ARTISTS = 6;
const MAX_POOL_ANCHORS = 6;
const ANCHOR_POOL_TTL_MS = 20 * 60 * 1000;
// A radio that failed to load is retried soon instead of being cached as an empty pool.
const POOL_RETRY_MS = 3 * 60 * 1000;
// Early skips stop penalising an artist once they are this old.
const SKIP_MEMORY_MS = 60 * 60 * 1000;
const VIABLE_SCORE = -25;
// Below this the best pick carries a major penalty (compilation, non-music, skipped artist...).
const WEAK_SCORE = 15;
const MAX_FALLBACK_QUERIES = 3;
const FALLBACK_RESULTS = 10;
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

const JUNK_PART_RE = /^(?:official\s*(?:mv|m\/v|music\s*video|video|audio|lyric\s*video|lyric\s*audio|visualizer)?|mv|m\/v|audio|lyrics?|live|music|music\s*clip|from\s*story(?:\s*.*)?)$/i;
// Bracketed metadata: [], (), and their full-width / lenticular forms.
const DECORATION_BRACKETS_RE = /\[[^\]]*\]|\([^)]*\)|\u3010[^\u3011]*\u3011|\uff08[^\uff09]*\uff09|\uff3b[^\uff3d]*\uff3d/g;
// Japanese corner quotes wrap the song title itself, so only the marks are dropped.
const CORNER_QUOTES_RE = /[\u300c\u300d\u300e\u300f]/g;
const CORNER_QUOTED_RE = /[\u300c\u300e]([^\u300d\u300f]{1,80})[\u300d\u300f]/g;
// "TV anime「Show」" names the tie-in, not the song.
const TIE_IN_MARKER_RE = /(?:\u30a2\u30cb\u30e1|\u6620\u753b|\u30c9\u30e9\u30de|\u5287\u5834\u7248|\u30b2\u30fc\u30e0|\u4e3b\u984c\u6b4c|\u30c6\u30fc\u30de|TV|CM)\s*$/i;
// K-pop convention: Artist 'Song' MV / Artist "Song" M/V
const STRAIGHT_QUOTED_RE = /^(.{1,60}?)\s+(?:'([^']{2,80})'|"([^"]{1,80})"|\u201c([^\u201d]{1,80})\u201d|\u2018([^\u2019]{2,80})\u2019)(?=$|[^\p{L}\p{N}])/u;
const SPACED_SEPARATOR_RE = /\s+(?:[-–—|:_]|\/\/?)\s+/;
const NATIVE_KJ_RE = /[\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF\u1100-\u11FF]/;
const NOISE_WORDS_RE = /\b(?:official\s*(?:music\s*video|lyric\s*video|lyric\s*audio|visualizer|video|audio|mv|m\/v)|music\s*video|music\s*clip|lyric\s*video|lyric\s*audio|lyrics?|mv|m\/v|4k|hd|remaster(?:ed)?)\b/gi;
const HASHTAG_RE = /(?:^|\s)#[^\s#]+/g;
// "ft"/"feat" only as a word of its own: "Taylor Swift" and "Daft Punk" are not collaborations.
const COLLAB_SPLIT_RE = /\s*,\s*|\s+(?:featuring|feat\.?|ft\.?|x|\u00d7|&|and)\s+|\s*\b(?:featuring|feat|ft)\b\.?\s*/i;
const COLLAB_DETECT_RE = /\s+(?:featuring|feat\.?|ft\.?|x|\u00d7)\s+|\s*\b(?:featuring|feat|ft)\b\.?/i;
const JOINT_CREDIT_RE = /\s+[x\u00d7]\s+/i;
// "Song ft. Guest" outside brackets: the guest credit is not part of the song's name.
const TRAILING_FEATURE_RE = /\s+(?:featuring|feat|ft)\b\.?.*$/i;
// "Song Ost.Series" / "Song เพลงประกอบ...": the soundtrack note is not part of the song's name either.
const BRACKET_CONTENT_RE = /\(([^)]*)\)|\[([^\]]*)\]|\u3010([^\u3011]*)\u3011/g;
const FEATURE_NOTE_RE = /^(?:featuring|feat|ft)\b\.?\s*(.+)$/i;
// Bracketed credits and tie-ins are notes about the song, not another name for it.
const BRACKET_NOTE_RE = /^(?:featuring|feat|ft|prod|ost|from)\b/i;
// Markets the Apple Music Thailand chart can vouch for.
const CHART_MARKETS = ['thai', 'latin', 'korean', 'japanese'];
const TRAILING_OST_RE = /\s+(?:ost\b\.?|\u0e40\u0e1e\u0e25\u0e07\u0e1b\u0e23\u0e30\u0e01\u0e2d\u0e1a).*$/i;

const VIBE_PATTERNS = {
    // Fan edits (AMV) re-cut someone else's song; they ride along a radio but are not the song.
    remix_mod: /\b(?:sped\s*up|slowed|reverb|nightcore|8d\s*audio|bass\s*boosted|mashup|dj\s*remix|remix|bootleg|nonstop|megamix|daycore|amv|anime\s*music\s*video)\b/i,
    // "live" and "cover" are ordinary words in song titles ("Live Forever", "Cover Me in Sunshine"),
    // so they only count as a format tag where they read as one: bracketed, trailing, or qualified.
    live: /\blive\s+(?:at|from|sessions?|version|ver|performance|concert|tour|stage|acoustic)\b|\blive\s+in\s+(?!(?:the|my|a|your|this)\s)|[(\[\u3010\uff08]\s*live\b|\blive\s*[)\]\u3011\uff09]|[-–—|:\/]\s*live\s*$|[\u0E00-\u0E7F]\s+live\b|\b(?:concert|festival|fancam|in\s*my\s*room|the\s*first\s*take|mtv\s*unplugged|tiny\s*desk)\b|\u0e04\u0e2d\u0e19\u0e40\u0e2a\u0e34\u0e23\u0e4c\u0e15|\u0e41\u0e2a\u0e14\u0e07\u0e2a\u0e14/i,
    cover_karaoke: /\b(?:karaoke|instrumental|backing\s*track|piano\s*(?:version|ver)|(?:guitar|drum|piano|violin|acoustic)\s*cover|fingerstyle|tutorial)\b|\bcover(?:ed)?\s+by\b|\bcover\s*(?:version|ver|song|of)\b|(?<!\b(?:for|take|under)\s)\bcover\s*(?=$|[)\]\u3011\uff09|\-–—:])|[\u0E00-\u0E7F]\s+cover\b|\u0e04\u0e32\u0e23\u0e32\u0e42\u0e2d\u0e40\u0e01\u0e30|\u0e04\u0e31\u0e1f\u0e40\u0e27\u0e2d\u0e23\u0e4c/i,
    compilation: /\b(?:full\s*album|compilation|1\s*hour|2\s*hours|hours?\s*mix|mixtape|medley|playlist)\b|\u0e23\u0e27\u0e21\u0e40\u0e1e\u0e25\u0e07|\u0e1f\u0e31\u0e07\u0e22\u0e32\u0e27|\u0e15\u0e48\u0e2d\u0e40\u0e19\u0e37\u0e48\u0e2d\u0e07/i,
    non_music: /\b(?:podcast|interview|behind\s*the\s*scenes|making\s*of|vlog|trailer|teaser|(?<!chain\s)reaction|review)\b|#shorts?\b|\u0e2a\u0e31\u0e21\u0e20\u0e32\u0e29\u0e13\u0e4c|\u0e40\u0e1a\u0e37\u0e49\u0e2d\u0e07\u0e2b\u0e25\u0e31\u0e07|\u0e15\u0e2d\u0e19\u0e17\u0e35\u0e48\s*\d+/i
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
 * Japanese uploads write "ＭＶ", "｜" and "（ ）" full-width; fold them to the ASCII the parsers expect.
 */
function foldWidth(text) {
    return String(text || '')
        .replace(/[\uff01-\uff5e]/g, char => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
        .replace(/\u3000/g, ' ');
}

/**
 * Removes bracketed metadata, hashtags, and video-format noise while preserving Unicode scripts.
 */
function stripTitleDecorations(title) {
    if (!title || typeof title !== 'string') return '';
    return foldWidth(title)
        .replace(DECORATION_BRACKETS_RE, ' ')
        .replace(CORNER_QUOTES_RE, ' ')
        .replace(HASHTAG_RE, ' ')
        .replace(NOISE_WORDS_RE, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Reduces "IVE 아이브" or "아이유 IU" to the romanised name that international uploads share.
 */
function latinAlias(name) {
    if (!name || !NATIVE_KJ_RE.test(name)) return '';
    // Collaborations keep every credited name; only a single act written twice is collapsed.
    if (/[,&\u00d7]|(?:^|\s)(?:feat\.?|ft\.?|x|and|with|vs\.?)(?:\s|$)/i.test(name)) return '';
    let firstRun = null;
    let run = [];
    for (const token of name.trim().split(/\s+/)) {
        if (NATIVE_KJ_RE.test(token)) {
            if (run.length > 0 && !firstRun) firstRun = run;
            run = [];
        } else {
            run.push(token);
        }
    }
    const joined = (firstRun || run).join(' ').trim();
    return /[A-Za-z]{2}/.test(joined) ? joined : '';
}

/**
 * "정국 (Jung Kook) 'Seven' MV": the bracket right after a native-script artist is its romanised name.
 */
function romanisedCredit(rawTitle, artist) {
    if (!artist || !NATIVE_KJ_RE.test(artist) || /[A-Za-z]{2}/.test(artist)) return '';
    const title = foldWidth(rawTitle);
    const at = title.indexOf(artist);
    if (at === -1) return '';
    const bracket = title.slice(at + artist.length).match(/^\s*[(\uff08]([^)\uff09]{2,40})[)\uff09]/);
    if (!bracket) return '';
    const name = bracket[1].trim();
    return /[A-Za-z]{2}/.test(name) && !NATIVE_KJ_RE.test(name) ? name : '';
}

/**
 * Reads titles that quote the song instead of using "Artist - Song":
 * Japanese "Artist「Song」" and K-pop "Artist 'Song' MV".
 */
function splitQuotedTitle(rawTitle) {
    const base = foldWidth(rawTitle)
        .replace(DECORATION_BRACKETS_RE, ' ')
        .replace(HASHTAG_RE, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!base) return null;

    CORNER_QUOTED_RE.lastIndex = 0;
    let match;
    while ((match = CORNER_QUOTED_RE.exec(base)) !== null) {
        const before = base.slice(0, match.index).trim();
        if (TIE_IN_MARKER_RE.test(before)) continue;
        const song = match[1].trim();
        // 「Official MV」 is decoration, not a song.
        if (!song.replace(NOISE_WORDS_RE, ' ').trim() || JUNK_PART_RE.test(song)) continue;
        const segments = before.replace(CORNER_QUOTES_RE, ' ').split(SPACED_SEPARATOR_RE);
        const artist = segments[segments.length - 1]
            .replace(NOISE_WORDS_RE, ' ')
            .replace(/^[\s\-–—|:\/]+|[\s\-–—|:\/]+$/g, '')
            .replace(/\s+/g, ' ')
            .trim();
        return { artist, song };
    }

    const straight = base.match(STRAIGHT_QUOTED_RE);
    if (!straight) return null;
    const before = straight[1].trim();
    const rest = base.slice(straight[0].length);
    // Thai titles quote freely (เพลง "..." ศิลปิน); they keep the separator parser.
    if (THAI_CHAR_RE.test(before)) return null;
    // "Artist - 'Song'" and "Nick "Name" Artist - Song" belong to the separator parser.
    if (/(?:^|\s)[-–—|:](?:\s|$)/.test(before) || /\s[-–—|:]\s/.test(rest)) return null;
    if (rest.trim().split(/\s+/).filter(Boolean).length > 4) return null;
    const song = (straight[2] || straight[3] || straight[4] || straight[5] || '').trim();
    if (!song) return null;
    return { artist: before.replace(NOISE_WORDS_RE, ' ').replace(/\s+/g, ' ').trim(), song };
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

function normalizeForComparison(text) {
    return (text || '')
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function matchesChannel(part, channel) {
    const compactChan = normalizeForComparison(channel).replace(/\s+/g, '');
    if (compactChan.length < 3) return false;
    const compactPart = normalizeForComparison(part).replace(/\s+/g, '');
    if (!compactPart) return false;
    return compactPart.includes(compactChan) || compactChan.includes(compactPart);
}

function splitTitleSegments(cleanedTitle, channel = '') {
    if (!cleanedTitle) return [];
    const spacedParts = cleanedTitle.split(SPACED_SEPARATOR_RE).map(p => p.trim()).filter(Boolean);
    if (spacedParts.length >= 2) return spacedParts;

    const compactParts = cleanedTitle.split(/\s*[-–—|]\s*/).map(p => p.trim()).filter(Boolean);
    if (compactParts.length >= 2 && compactParts.every(p => p.length > 2 || THAI_CHAR_RE.test(p))) {
        // "Anti-Hero" and "blink-182" are one name, not "Artist-Song", unless the uploader is one side.
        const onlyTightHyphens = !/[–—|]/.test(cleanedTitle)
            && cleanedTitle.split('-').length - 1 === (cleanedTitle.match(/[A-Za-z0-9]-(?=[A-Za-z0-9])/g) || []).length;
        if (onlyTightHyphens && !compactParts.some(p => matchesChannel(p, channel))) {
            return [cleanedTitle];
        }
        return compactParts;
    }
    return [cleanedTitle];
}

function resolvePairOrder(left, right, channel) {
    if (channel) {
        const leftMatches = matchesChannel(left, channel);
        const rightMatches = matchesChannel(right, channel);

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

    // "A ft. B - Song" and "Artist - Song ft. Guest" both lead with the artist, so a featured guest
    // never moves it; only a joint credit on the right ("Song - A x B") does.
    const leftHasCollab = COLLAB_DETECT_RE.test(left);
    const rightHasCollab = COLLAB_DETECT_RE.test(right);
    if (leftHasCollab && !rightHasCollab) return { rawArtist: left, rawSong: right };
    if (JOINT_CREDIT_RE.test(right) && !leftHasCollab) return { rawArtist: right, rawSong: left };

    if (leftHasThai) {
        return { rawArtist: right, rawSong: left };
    }
    return { rawArtist: left, rawSong: right };
}

function buildCanonicalTitle(songStr) {
    return (songStr || '')
        .toLowerCase()
        .replace(SONG_PREFIX_RE, '')
        .replace(TRAILING_FEATURE_RE, '')
        .replace(TRAILING_OST_RE, '')
        .replace(COLLAB_SPLIT_RE, ' ')
        .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        // A bare trailing "Audio" is a format note on the song side only; "Bedroom Audio" is a band.
        .replace(/(?<=\S)\s+audio$/, '');
}

/**
 * Bracketed second names of a song: "ดาวหางฮัลเลย์ (Halley's Comet)" is charted under either one.
 */
function alternateTitles(rawTitle, canonicalTitle) {
    const found = [];
    for (const match of foldWidth(rawTitle).matchAll(BRACKET_CONTENT_RE)) {
        const inner = (match[1] ?? match[2] ?? match[3] ?? '').replace(NOISE_WORDS_RE, ' ').trim();
        if (!inner || JUNK_PART_RE.test(inner) || BRACKET_NOTE_RE.test(inner)) continue;
        const alt = buildCanonicalTitle(inner);
        if (alt.length >= 2 && alt !== canonicalTitle && !found.includes(alt)) found.push(alt);
        if (found.length === 3) break;
    }
    return found;
}

/**
 * Guests a catalogue names in the title: "ขึ้นใจ (3am call) [feat. BLVCKHEART]".
 */
function featuredCredits(rawTitle) {
    const guests = [];
    for (const match of foldWidth(rawTitle).matchAll(BRACKET_CONTENT_RE)) {
        const note = (match[1] ?? match[2] ?? match[3] ?? '').trim().match(FEATURE_NOTE_RE);
        if (note) guests.push(...stripCollaborators(note[1]).all);
    }
    return [...new Set(guests)];
}

/**
 * Extracts normalized artist, label, canonical song title, and token profile from a track.
 */
function parseTrackIdentity(track) {
    if (!track) {
        return { artist: '', artists: [], aliases: [], label: '', canonicalTitle: '', altTitles: [], channel: '', titleTokens: [] };
    }

    const channel = cleanChannelName(track.author);
    let label = isLabelChannel(track.author) ? channel : '';
    const cleanedTitle = stripTitleDecorations(track.title || '');

    let rawArtist = '';
    let rawSong = cleanedTitle;
    const quoted = splitQuotedTitle(track.title || '');
    if (quoted) {
        rawSong = quoted.song;
        if (quoted.artist && isLabelChannel(quoted.artist)) {
            if (!label) label = quoted.artist.toLowerCase().replace(/\|/g, ' ').replace(/\s+/g, ' ').trim();
        } else {
            rawArtist = quoted.artist;
        }
        if (!rawArtist && !label) rawArtist = channel;
    } else {
        const contentParts = [];
        for (const part of splitTitleSegments(cleanedTitle, channel)) {
            // Removing "Official MV" can strand a separator: "Song - Artist | Official MV" -> "Artist |".
            const trimmed = part.replace(/^[:\-–—|\/_\s]+|[:\-–—|\/_\s]+$/g, '').trim();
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

        if (contentParts.length >= 2) {
            // A label's name says nothing about which side is the artist, except "<Artist>VEVO" channels.
            const orderHint = label && !/vevo$/.test(channel) ? '' : channel;
            const resolved = resolvePairOrder(contentParts[0], contentParts[1], orderHint);
            rawArtist = resolved.rawArtist;
            rawSong = resolved.rawSong;
        } else if (contentParts.length === 1) {
            rawSong = contentParts[0];
            rawArtist = label ? '' : channel;
        }
    }

    rawArtist = romanisedCredit(track.title || '', rawArtist) || latinAlias(rawArtist) || rawArtist;
    const collab = stripCollaborators(rawArtist);
    const canonicalTitle = buildCanonicalTitle(rawSong);
    const tokenBase = `${canonicalTitle} ${collab.all.join(' ')}`.trim();
    const titleTokens = [...new Set(tokenBase.split(/\s+/).filter(t => t.length >= 2))];
    const channelAlias = latinAlias(channel);

    return {
        artist: collab.primary,
        artists: collab.all,
        aliases: channelAlias ? [channelAlias] : [],
        label,
        canonicalTitle,
        altTitles: alternateTitles(track.title || '', canonicalTitle),
        channel,
        titleTokens
    };
}

/**
 * Identity for catalogue rows (chart feeds) whose title and artist arrive as clean, separate fields.
 */
function parseCatalogIdentity(entry) {
    const author = foldWidth(entry?.author).replace(DECORATION_BRACKETS_RE, ' ').replace(/\s+/g, ' ').trim();
    const collab = stripCollaborators(author);
    const canonicalTitle = buildCanonicalTitle(stripTitleDecorations(entry?.title || ''));
    return {
        artist: collab.primary,
        artists: collab.all,
        featured: featuredCredits(entry?.title || ''),
        aliases: [],
        label: '',
        canonicalTitle,
        altTitles: alternateTitles(entry?.title || '', canonicalTitle),
        channel: '',
        titleTokens: []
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

// Music markets for releases whose title alone reads as English: "BTS - Dynamite" is K-pop.
// Names are compared whole (never as words inside a title), in compactName() form.
const KOREAN_ARTISTS = new Set([
    'bts', 'blackpink', 'newjeans', 'njz', 'aespa', 'straykids', 'lesserafim', 'illit', 'babymonster',
    'enhypen', 'itzy', 'nct', 'nct127', 'nctdream', 'nctu', 'wayv', 'riize', 'redvelvet', 'twice', 'ive',
    'gidle', 'idle', 'seventeen', 'txt', 'tomorrowxtogether', 'ateez', 'nmixx', 'treasure', 'ikon', 'winner',
    'bigbang', 'gdragon', 'taeyang', 'exo', 'shinee', 'superjunior', 'girlsgeneration', 'snsd', 'taeyeon',
    'iu', 'psy', 'mamamoo', 'hwasa', 'sunmi', 'chungha', 'zico', 'jaypark', 'akmu', 'day6', 'theboyz',
    'monstax', 'kissoflife', 'fiftyfifty', 'stayc', 'kep1er', 'zerobaseone', 'zb1', 'boynextdoor', 'tws',
    'plave', 'bibi', 'heize', 'bolbbalgan4', '10cm', 'younha', 'meovv', 'hearts2hearts', 'cortis',
    'alldayproject', 'qwer', 'jungkook', 'jimin', 'suga', 'agustd', 'jhope', 'jennie', 'jisoo', 'rose',
    'lloud', 'got7', 'everglow', 'dreamcatcher', 'oneus', 'p1harmony', 'xikers', 'izna', 'kiiikiii'
]);
const JAPANESE_ARTISTS = new Set([
    'yoasobi', 'kenshiyonezu', 'officialhigedandism', 'fujiikaze', 'kazefujii', 'yorushika', 'kinggnu',
    'backnumber', 'radwimps', 'oneokrock', 'aimer', 'ado', 'vaundy', 'mrsgreenapple', 'zutomayo',
    'creepynuts', 'imase', 'natori', 'tuki', 'aimyon', 'hikaruutada', 'utadahikaru', 'genhoshino',
    'hoshinogen', 'sekainoowari', 'bumpofchicken', 'asiankungfugeneration', 'spitz', 'mrchildren',
    'babymetal', 'manwithamission', 'myfirststory', 'uverworld', 'kanaboon', 'ikimonogakari', 'reol',
    'milet', 'kessokuband', 'hoshimachisuisei', 'ryokuoushokushakai', 'saucydog', 'novelbright',
    'supercell', 'egoist', 'linkedhorizon', 'hiroyukisawano', 'sawanohiroyuki', 'mariyatakeuchi',
    'mikimatsubara', 'tatsuroyamashita', 'atarashiigakko', 'numberi', 'snowman', 'befirst', 'jo1', 'niziu',
    'yuuri', 'taniyuuki', 'omoinotake', 'hitsujibungaku', 'indigolaend', 'aiko', 'kocchinokento', 'eill',
    'tkfromlingtositesigure', 'lingtositesigure'
]);
// Words an official channel adds around the act's name ("TWICE JAPAN OFFICIAL YouTube Channel").
const GENERIC_CHANNEL_WORDS = new Set([
    'japan', 'korea', 'global', 'world', 'youtube', 'music', 'records', 'entertainment', 'staff', 'label', 'jp', 'kr'
]);
const LABEL_MARKETS = [
    ['korean', ['1thek', 'hybe labels', 'smtown', 'jyp entertainment', 'yg entertainment', 'stone music', 'bighit']],
    ['japanese', ['avex', 'the first take', 'lantis', 'aniplex', 'toho animation', 'pony canyon', 'king records', 'victor entertainment']],
    ['thai', [
        'genelab', 'gmm grammy', 'gmm music', 'boxx music', 'whattheduck', 'smallroom', 'officialwhitemusic',
        'white music', 'spicydisc', 'loveis', 'wayfer records', 'muzik move', 'kicks records', 'rsiam',
        'rsfriends', 'high cloud entertainment', 'yupp', 'hypetrain', 'home run music', 'tissued',
        'rats records', 'sanamluang music', 'me records', 'genie records', 'genierock', 'werecords',
        LABEL_JOHNNY_MUSIC, LABEL_BANGOERN, LABEL_SERNG, LABEL_THAIBAN
    ]]
];
const HANGUL_PAIR_RE = /[\uAC00-\uD7A3]{2}/;
const KANA_RE = /[\u3041-\u30FF]/;

function compactName(value) {
    return (value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}]/gu, '');
}

function labelMarket(label) {
    if (!label) return '';
    // Whole words only: "awesome records" is not "me records".
    const padded = ` ${normalizeForComparison(label)} `;
    for (const [market, names] of LABEL_MARKETS) {
        if (names.some(name => padded.includes(` ${name} `))) return market;
    }
    return '';
}

/**
 * Infers a market from who released the track: its label, its primary artist, or the uploader channel.
 */
function creditMarket(identity) {
    const fromLabel = labelMarket(identity.label);
    if (fromLabel) return fromLabel;

    const channel = identity.channel || '';
    if (/\bk[- ]?pop\b/.test(channel)) return 'korean';
    if (/\bj[- ]?pop\b/.test(channel)) return 'japanese';

    // "twice japan youtube" is still the act's own channel; "suga free" is somebody else.
    const channelAct = channel.split(/\s+/).filter(word => word && !GENERIC_CHANNEL_WORDS.has(word)).join(' ');
    const names = [identity.artist, channelAct, ...(identity.aliases || [])];

    let korean = false;
    let japanese = false;
    for (const name of names) {
        const key = compactName(name);
        if (!key) continue;
        if (KOREAN_ARTISTS.has(key)) korean = true;
        if (JAPANESE_ARTISTS.has(key)) japanese = true;
    }
    if (korean === japanese) return '';
    return korean ? 'korean' : 'japanese';
}

/**
 * Classifies a track by music market. The title's own script wins; otherwise bracketed credits,
 * the label, and known artists decide. `inferred` marks a result the title text alone would not give,
 * and `soft` marks one that may only ever help a candidate (it is never grounds for a penalty).
 */
function classifyTrack(track, identity = null) {
    const text = detectScripts(track?.title || '');
    const result = { primary: text.primary, scripts: text.scripts, textPrimary: text.primary, inferred: false, soft: false };
    if (text.primary === 'korean' || text.primary === 'japanese') {
        text.scripts.delete('latin');
        return result;
    }
    if (!['latin', 'unknown', 'cjk'].includes(text.primary)) return result;

    const credit = creditMarket(identity || parseTrackIdentity(track));
    const raw = `${track?.title || ''} ${track?.author || ''}`;
    const korean = HANGUL_PAIR_RE.test(raw) || credit === 'korean';
    const japanese = KANA_RE.test(raw) || credit === 'japanese';
    if (korean !== japanese) {
        const primary = korean ? 'korean' : 'japanese';
        return { primary, scripts: new Set([primary]), textPrimary: text.primary, inferred: true, soft: false };
    }
    if (!korean && credit === 'thai') {
        return { primary: 'thai', scripts: new Set(['thai', ...text.scripts]), textPrimary: text.primary, inferred: true, soft: true };
    }
    return result;
}

/**
 * The market most of a radio pool belongs to, or '' when it is mixed or plainly Latin.
 * YouTube builds a radio around its seed, so this places a seed whose own title is ambiguous.
 */
function poolMarket(tracks) {
    const counts = new Map();
    let total = 0;
    for (const track of tracks || []) {
        if (!track) continue;
        const primary = classifyTrack(track).primary;
        if (primary === 'unknown') continue;
        total++;
        counts.set(primary, (counts.get(primary) || 0) + 1);
    }
    let best = '';
    let bestCount = 0;
    for (const [script, count] of counts) {
        if (script !== 'latin' && count > bestCount) {
            best = script;
            bestCount = count;
        }
    }
    return bestCount >= 5 && bestCount >= total * 0.55 ? best : '';
}

/**
 * The market an anchor's radio serves, or null while that is still unknown: an English-looking
 * title is only placed once its own radio has loaded ("ILLSLICK - Best Thing" is Thai rap).
 */
function anchorMarket(profile) {
    const primary = profile?.scriptInfo?.primary;
    if (!primary) return null;
    if (!['latin', 'unknown', 'cjk'].includes(primary)) return primary;
    if (profile.poolMarket) return profile.poolMarket;
    if (profile.poolMarket === '' && primary === 'latin') return 'latin';
    return null;
}

// Rolling demand across this bot process. Autoplay must never amplify itself.
const requests = [];
const demand = new Map();
function recordRequest(id) {
    if (!id) return;
    requests.push(id);
    demand.set(id, (demand.get(id) || 0) + 1);
    if (requests.length > 2000) {
        const oldest = requests.shift();
        const remaining = demand.get(oldest) - 1;
        if (remaining) demand.set(oldest, remaining);
        else demand.delete(oldest);
    }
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
    // "Song Title LIVE": a shouted trailing tag in an otherwise normally-cased title.
    if (/\sLIVE\s*$/.test(rawTitle) && rawTitle !== rawTitle.toUpperCase()) {
        tags.add('live');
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
        this._lastPlay = null;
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
        this._lastPlay = null;
    }

    clear() {
        this.reset();
    }

    /** The part of the session worth keeping across a bot restart (plain JSON). */
    exportSession() {
        return {
            playedIds: [...this.playedIds].slice(-150),
            playedTitles: [...this.playedTitles].slice(-80),
            recentArtists: [...this.recentArtists],
            consecutiveAutoplayCount: this.consecutiveAutoplayCount,
            anchors: this.anchors.map(a => ({
                identifier: a.identifier, uri: a.uri, title: a.title, author: a.author, duration: a.duration,
                hop: a.hop, poolMarket: a.poolMarket
            }))
        };
    }

    /** Picks the session back up; currentTrack is the song that resumes, which was already counted. */
    importSession(state, currentTrack = null) {
        if (!state) return;
        this.reset();
        for (const id of state.playedIds || []) this._addBounded(this.playedIds, id, MAX_PLAYED_IDS);
        for (const title of state.playedTitles || []) this._addBounded(this.playedTitles, title, MAX_PLAYED_TITLES);
        this.recentArtists.push(...(state.recentArtists || []));
        this.consecutiveAutoplayCount = state.consecutiveAutoplayCount || 0;
        for (const saved of state.anchors || []) {
            const profile = this._buildTrackProfile(saved, parseTrackIdentity(saved), saved.hop || 0);
            if (saved.poolMarket !== undefined) profile.poolMarket = saved.poolMarket;
            this.anchors.push(profile);
        }
        if (currentTrack) {
            this._lastPlay = {
                key: extractVideoId(currentTrack) || currentTrack.uri || currentTrack.identifier || '',
                titleKey: '',
                artist: '',
                isAutoplay: Boolean(currentTrack.isAutoplay)
            };
        }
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

    // The Thailand chart only ranks international releases, so Thai sessions never need it.
    _refreshChartFor(script) {
        if (CHART_MARKETS.includes(script)) {
            void thailandChart.refresh(parseCatalogIdentity);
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
            scriptInfo: classifyTrack(track, identity),
            vibeTags: detectVibeTags(track.title || ''),
            hop,
            addedAt: Date.now()
        };
    }

    recordTrackPlay(track) {
        if (!track) return;

        const videoId = extractVideoId(track);
        this._addBounded(this.playedIds, videoId, MAX_PLAYED_IDS);
        this._addBounded(this.playedIds, track.identifier, MAX_PLAYED_IDS);
        this._addBounded(this.playedIds, track.uri, MAX_PLAYED_IDS);

        // Track loop and queue-of-one loop start the same track again: nothing new was requested or heard.
        const playKey = videoId || track.uri || track.identifier || '';
        if (playKey && this._lastPlay && this._lastPlay.key === playKey
            && this._lastPlay.isAutoplay === Boolean(track.isAutoplay)) return;

        const identity = parseTrackIdentity(track);
        const titleKey = identity.canonicalTitle && identity.canonicalTitle.length >= 3 ? identity.canonicalTitle : '';
        const titleIsNew = Boolean(titleKey) && !this.playedTitles.has(titleKey);
        if (titleKey) {
            this._addBounded(this.playedTitles, titleKey, MAX_PLAYED_TITLES);
        }

        if (identity.artist) {
            this.recentArtists.push(identity.artist);
            while (this.recentArtists.length > MAX_RECENT_ARTISTS) {
                this.recentArtists.shift();
            }
        }

        this._lastPlay = {
            key: playKey,
            titleKey: titleIsNew ? titleKey : '',
            artist: identity.artist || '',
            isAutoplay: Boolean(track.isAutoplay)
        };

        if (track.isAutoplay) {
            this.consecutiveAutoplayCount++;
            return;
        }

        // User manually requested a song: reset or pivot away from long autoplay chains
        recordRequest(videoId);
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
        this._refreshChartFor(profile.scriptInfo.primary);
        const key = profile.id || profile.uri || profile.identifier;
        const existingIdx = this.anchors.findIndex(a => (a.id || a.uri || a.identifier) === key);
        if (existingIdx !== -1) {
            profile.poolMarket = this.anchors[existingIdx].poolMarket;
            this.anchors.splice(existingIdx, 1);
        }

        this.anchors.push(profile);
        while (this.anchors.length > MAX_ANCHORS) {
            this.anchors.shift();
        }
    }

    /**
     * The track never reached the listener (stream or playback error). That is not a skip:
     * nothing is learned about taste, and the song stays eligible through another upload.
     */
    recordTrackFailure(track) {
        if (!track) return;
        const key = extractVideoId(track) || track.uri || track.identifier || '';
        const last = this._lastPlay;
        if (!last || !key || last.key !== key) return;

        if (last.titleKey) this.playedTitles.delete(last.titleKey);
        if (last.artist && this.recentArtists[this.recentArtists.length - 1] === last.artist) {
            this.recentArtists.pop();
        }
        if (last.isAutoplay && this.consecutiveAutoplayCount > 0) {
            this.consecutiveAutoplayCount--;
        }
        this._lastPlay = null;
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

            // A seed with an English-looking title belongs to whatever market its own radio is made of.
            const scripts = new Set(anchor.scriptInfo.scripts);
            if (anchor.poolMarket && ['latin', 'unknown', 'cjk'].includes(anchor.scriptInfo.primary)) {
                scripts.add(anchor.poolMarket);
            }
            for (const script of scripts) {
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
        const skipCutoff = Date.now() - SKIP_MEMORY_MS;
        for (const skipped of this.skippedTracks) {
            if (skipped.at < skipCutoff) continue;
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

    /**
     * The newest request sets the session's market. Older anchors and liked picks from another market
     * are dropped, so a Thai session followed by an English request does not interleave both radios.
     * Returns the ids whose pools no longer belong to the session.
     */
    _pruneMarketConflicts() {
        const newest = this.anchors[this.anchors.length - 1];
        const market = newest ? anchorMarket(newest) : null;
        const removed = new Set();
        if (!market) return removed;

        const prune = (list) => {
            for (let i = list.length - 1; i >= 0; i--) {
                const entry = list[i];
                if (entry === newest) continue;
                const other = anchorMarket(entry);
                if (other && other !== market) {
                    if (entry.id) removed.add(entry.id);
                    list.splice(i, 1);
                }
            }
        };
        prune(this.anchors);
        prune(this.likedAutoplay);
        if (removed.size > 0) {
            console.log(`[Player:Autoplay] Session market is now "${market}": dropped ${removed.size} off-market seed(s)`);
        }
        return removed;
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

    /**
     * True when a radio list is missing and may be (re)fetched now.
     */
    _needsRadio(pool, list) {
        if (!pool) return true;
        if (Array.isArray(pool[list])) return false;
        return Date.now() >= (pool[`${list}RetryAt`] || 0);
    }

    /**
     * Loads one radio list for a seed. A blocked or failed extraction comes back as the seed alone
     * (or nothing); that is stored as "missing, retry soon" rather than as an empty 20-minute pool.
     */
    async _loadRadio(videoId, list, url, requester, limit) {
        let tracks = null;
        try {
            const res = await this.player.manager.search(url, { requester, forcePlaylist: true, limit });
            const found = (res && Array.isArray(res.tracks)) ? res.tracks.filter(Boolean) : [];
            if (found.length >= 2) tracks = found;
        } catch (err) {
            console.warn(`[Player:Autoplay] Radio fetch failed for ${videoId}:`, err.message);
        }

        const patch = tracks
            ? { [list]: tracks, [`${list}RetryAt`]: 0 }
            : { [list]: null, [`${list}RetryAt`]: Date.now() + POOL_RETRY_MS };
        return this._savePoolEntry(videoId, patch);
    }

    /**
     * Records each anchor's radio market on the anchor itself, so it outlives the pool's TTL.
     */
    _syncAnchorMarkets() {
        for (const anchor of this.anchors) {
            if (anchor.poolMarket !== undefined || !anchor.id) continue;
            const pool = this.anchorPools.get(anchor.id);
            if (pool && Array.isArray(pool.rdTracks)) {
                anchor.poolMarket = poolMarket(pool.rdTracks);
            }
        }
    }

    async _ensureAnchorPools(activeAnchors, requester, lastTrack, maxDuration) {
        if (youtubeCircuit.isOpen() || activeAnchors.length === 0) {
            return activeAnchors;
        }

        let budget = 2;
        const poolAnchors = [...activeAnchors];

        for (const anchor of activeAnchors) {
            if (budget <= 0) break;
            if (!this._needsRadio(this._getPoolEntry(anchor.id), 'rdTracks')) continue;

            const radioUrl = `https://www.youtube.com/watch?v=${anchor.id}&list=RD${anchor.id}`;
            await this._loadRadio(anchor.id, 'rdTracks', radioUrl, requester, 30);
            budget--;
        }

        const primary = activeAnchors[0];
        const primaryPool = primary ? this._getPoolEntry(primary.id) : null;
        const freshCount = this._countFreshInPools(poolAnchors, lastTrack, maxDuration);

        if (primary && budget > 0 && this._needsRadio(primaryPool, 'rdamvmTracks')
            && (activeAnchors.length === 1 || freshCount < 8)) {
            const musicUrl = `https://music.youtube.com/watch?v=${primary.id}&list=RDAMVM${primary.id}`;
            await this._loadRadio(primary.id, 'rdamvmTracks', musicUrl, requester, 25);
            budget--;
        }

        // Controlled 1-hop expansion from unskipped liked autoplay track only if primary pools are nearly exhausted
        const updatedFresh = this._countFreshInPools(poolAnchors, lastTrack, maxDuration);
        if (updatedFresh < 5 && budget > 0 && this.likedAutoplay.length > 0) {
            for (let i = this.likedAutoplay.length - 1; i >= 0; i--) {
                const liked = this.likedAutoplay[i];
                if (!liked.id || poolAnchors.some(a => a.id === liked.id)) continue;

                let pool = this._getPoolEntry(liked.id);
                if (this._needsRadio(pool, 'rdTracks')) {
                    const url = `https://www.youtube.com/watch?v=${liked.id}&list=RD${liked.id}`;
                    pool = await this._loadRadio(liked.id, 'rdTracks', url, requester, 20);
                    budget--;
                }
                if (pool && pool.rdTracks && pool.rdTracks.length > 0) {
                    poolAnchors.push({ id: liked.id, weight: 0.45, hop: 1 });
                }
                break;
            }
        }

        this._syncAnchorMarkets();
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
        const market = classifyTrack(track, identity);
        const scriptInfo = { primary: market.primary };
        // An inferred market may confirm a match. It only counts against a candidate when it is a firm
        // Korean/Japanese credit outside a Thai session; otherwise the title text is what gets judged.
        if (market.inferred && market.primary !== profile.dominantScript
            && (market.soft || profile.dominantScript === 'thai')) {
            scriptInfo.primary = market.textPrimary;
        }
        // A kanji-only title ("廻廻奇譚", "紅蓮華") carries no kana, but in a Japanese session it is Japanese.
        if (scriptInfo.primary === 'cjk' && profile.dominantScript === 'japanese') {
            scriptInfo.primary = 'japanese';
        }
        if (profile.dominantScript !== 'unknown') {
            let charted = null;
            if (scriptInfo.primary === profile.dominantScript) {
                score += 24;
                if (['japanese', 'korean', 'latin'].includes(scriptInfo.primary)) {
                    const plays = demand.get(extractVideoId(track)) || 0;
                    score += Math.min(14, Math.max(0, plays - 1) * 4);
                }
                if (CHART_MARKETS.includes(scriptInfo.primary)) charted = thailandChart.entryOf(identity);
            } else if (scriptInfo.primary === 'latin' && profile.dominantScript === 'thai') {
                score -= 6;
                // Thai acts often title a song in English ("PUN - DAY ONE"); the chart knows them as Thai.
                const found = thailandChart.entryOf(identity);
                if (found?.thai) charted = found;
            } else if (scriptInfo.primary !== 'unknown' && scriptInfo.primary !== 'latin') {
                if ((profile.scriptWeights.get(scriptInfo.primary) || 0) > 0) {
                    score += 10;
                } else {
                    score -= 60;
                }
            } else if (scriptInfo.primary === 'latin' && profile.dominantScript !== 'latin') {
                score -= 6;
            }
            if (charted) {
                entry.thailandRank = charted.rank;
                score += 20 - Math.floor((charted.rank - 1) / 10);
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

        const viable = scoredEntries.filter(e => e.score >= VIABLE_SCORE);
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

    /**
     * Keyword searches to fall back on, most relevant first: the newest request, what just played,
     * then older requests and autoplay picks the listeners sat through.
     */
    _buildFallbackQueries(lastTrack) {
        const queries = [];
        const add = (identity) => {
            if (!identity || queries.length >= MAX_FALLBACK_QUERIES) return;
            const query = identity.artist
                ? `${identity.artist} song`
                : (identity.canonicalTitle ? `${identity.canonicalTitle} music` : '');
            if (query && !queries.includes(query)) queries.push(query);
        };

        const anchors = [...this.anchors].reverse();
        add(anchors[0]?.identity);
        if (lastTrack && !this._isTrackSkipped(lastTrack)) add(parseTrackIdentity(lastTrack));
        for (const anchor of anchors.slice(1)) add(anchor.identity);
        for (let i = this.likedAutoplay.length - 1; i >= 0; i--) add(this.likedAutoplay[i].identity);
        return queries;
    }

    /**
     * Keyword search used when no radio pool is available or none of it is worth playing.
     * Moves on to the next query until one yields a candidate without a major penalty.
     */
    async _searchFallback(profile, lastTrack, maxDuration, requester) {
        let best = null;
        for (const query of this._buildFallbackQueries(lastTrack)) {
            console.log(`[Player:Autoplay] Fallback keyword search: "${query}"`);
            let res = null;
            try {
                res = await this.player.manager.search(query, { requester, results: FALLBACK_RESULTS });
            } catch (err) {
                console.warn(`[Player:Autoplay] Fallback search failed for "${query}":`, err.message);
            }
            if (!res || !Array.isArray(res.tracks) || res.tracks.length === 0) continue;

            const pick = this._scoreCandidates([], profile, lastTrack, maxDuration, res.tracks);
            if (pick && (!best || pick.score > best.score)) best = pick;
            if (best && best.score >= WEAK_SCORE) break;
        }
        return best;
    }

    async findNextTrack(lastTrack) {
        try {
            const requester = lastTrack?.requester || this.player.manager.client?.user;
            let profile = this.buildSessionProfile();
            this._refreshChartFor(profile.dominantScript);
            const tierConfig = subscriptionManager.getTierConfig(this.player.guildId);
            const maxDuration = tierConfig.isSupporter
                ? (profile.hasLongAnchors ? LONG_ANCHOR_MAX_DURATION_SEC : DEFAULT_MAX_DURATION_SEC)
                : Math.min(tierConfig.maxSongDuration || DEFAULT_MAX_DURATION_SEC, DEFAULT_MAX_DURATION_SEC);

            const activeAnchors = this._selectActiveAnchors(lastTrack);
            let chosen = null;

            if (activeAnchors.length > 0 && !youtubeCircuit.isOpen()) {
                let poolAnchors = await this._ensureAnchorPools(activeAnchors, requester, lastTrack, maxDuration);
                // The radios just loaded can place an anchor whose title alone was ambiguous.
                const dropped = this._pruneMarketConflicts();
                if (dropped.size > 0) {
                    poolAnchors = poolAnchors.filter(a => !dropped.has(a.id));
                    for (let i = activeAnchors.length - 1; i >= 0; i--) {
                        if (dropped.has(activeAnchors[i].id)) activeAnchors.splice(i, 1);
                    }
                }
                profile = this.buildSessionProfile();
                this._refreshChartFor(profile.dominantScript);
                chosen = this._scoreCandidates(poolAnchors, profile, lastTrack, maxDuration);
            }

            // No pool, or nothing in it but compilations/off-language picks: a search may do better.
            if (!chosen || chosen.score < WEAK_SCORE) {
                const fallback = await this._searchFallback(profile, lastTrack, maxDuration, requester);
                if (fallback && (!chosen || fallback.score > chosen.score)) chosen = fallback;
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
                + (chosen.thailandRank ? ` | Apple Music TH #${chosen.thailandRank}` : '')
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
module.exports.parseCatalogIdentity = parseCatalogIdentity;
module.exports.classifyTrack = classifyTrack;
module.exports.detectScripts = detectScripts;
module.exports.detectVibeTags = detectVibeTags;
