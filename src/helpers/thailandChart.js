const URL_TH = 'https://rss.marketingtools.apple.com/api/v2/th/music/most-played/100/songs.json';
const HOUR = 3600000;
const THAI_RE = /[\u0E00-\u0E7F]/;
let entries = new Map();
let refreshAt = 0;
let expiresAt = 0;
let pending = null;

// Accent-insensitive so "ROSÉ" on the chart matches "ROSE" in a video title.
function normalize(value) {
    return String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}]/gu, '');
}

function names(values) {
    return [...new Set(values.map(normalize).filter(Boolean))];
}

function creditNames(identity) {
    return names([identity.artist, ...(identity.artists || []), identity.channel, ...(identity.aliases || [])]);
}

// "ดาวหางฮัลเลย์ (Halley's Comet)" is charted under either name.
function titleNames(identity) {
    return names([identity.canonicalTitle, ...(identity.altTitles || [])]);
}

// Shared by all players in this process. Keep the previous snapshot on transient errors.
function refresh(parseIdentity) {
    if (pending || Date.now() < refreshAt) return pending || Promise.resolve();
    pending = Promise.resolve().then(async () => {
        const response = await fetch(URL_TH, { signal: AbortSignal.timeout(8000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const songs = (await response.json())?.feed?.results;
        if (!Array.isArray(songs)) throw new Error('Unexpected chart payload');
        const rows = [];
        songs.forEach((song, index) => {
            const { name, artistName } = song || {};
            if (!name || !artistName) return;
            const identity = parseIdentity({ title: name, author: artistName });
            const credits = creditNames(identity);
            const titles = titleNames(identity);
            if (!credits.length || !titles.length) return;
            rows.push({
                rank: index + 1,
                credits,
                guests: names(identity.featured || []),
                titles,
                thai: THAI_RE.test(name + artistName)
            });
        });
        // An act with a Thai-language entry is a Thai act, so its English-titled songs are Thai-market too.
        const thaiActs = new Set(rows.filter(row => row.thai).flatMap(row => row.credits));
        const next = new Map();
        for (const row of rows) {
            const entry = { rank: row.rank, thai: row.thai || row.credits.some(name => thaiActs.has(name)) };
            // Every credited artist and every name of the song is a key: uploads disagree on both.
            for (const artist of [...row.credits, ...row.guests]) {
                for (const title of row.titles) {
                    const key = artist + ':' + title;
                    if (!next.has(key)) next.set(key, entry);
                }
            }
        }
        if (!next.size) throw new Error('No usable chart entries');
        entries = next;
        refreshAt = Date.now() + 6 * HOUR;
        expiresAt = Date.now() + 48 * HOUR;
    }).catch(error => {
        refreshAt = Date.now() + HOUR / 4;
        console.warn('[Autoplay] Thailand chart unavailable:', error.message);
    }).finally(() => { pending = null; });
    return pending;
}

// { rank, thai }: thai marks a Thai-market song, whatever language its title is in.
function entryOf(identity) {
    if (!identity || !entries.size || Date.now() >= expiresAt) return null;
    const credits = creditNames(identity);
    let best = null;
    for (const title of titleNames(identity)) {
        for (const name of credits) {
            const entry = entries.get(name + ':' + title);
            if (entry && (!best || entry.rank < best.rank)) best = entry;
        }
    }
    return best;
}

function rankOf(identity) {
    return entryOf(identity)?.rank ?? null;
}

module.exports = { refresh, rankOf, entryOf };
