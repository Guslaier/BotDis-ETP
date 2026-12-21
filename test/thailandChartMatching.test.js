const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../src/helpers/autoplayEngine');
const chart = require('../src/helpers/thailandChart');

const HOUR = 3600000;
const FEED = [
    { name: 'Die With A Smile', artistName: 'Lady Gaga & Bruno Mars' },
    { name: 'APT.', artistName: 'ROSÉ & Bruno Mars' },
    { name: 'Anti-Hero', artistName: 'Taylor Swift' },
    { name: 'Seven (feat. Latto)', artistName: 'Jung Kook' },
    { name: 'เพลงไทย', artistName: 'ศิลปิน' },
    { name: 'Ditto', artistName: 'NewJeans' },
    { name: 'KICK BACK', artistName: 'Kenshi Yonezu' },
    // Thai rows as Apple Music lists them: second names and guests in brackets.
    { name: 'ข้างกัน (City) [feat. ออม TELEx TELEXs]', artistName: 'Three Man Down' },
    { name: "Halley's Comet", artistName: 'fellow fellow' },
    { name: 'เพลงรักที่เธอไม่ฟัง', artistName: 'fellow fellow & Kakagoesbackhome' },
    { name: 'DAY ONE', artistName: 'PUN' },
    { name: 'ขอแค่นี้ (Forever n ever)', artistName: 'PUN' },
    { name: 'ขึ้นใจ (3am call) [feat. BLVCKHEART]', artistName: 'Mirrr' },
    { name: 'CURSE (รักใครไม่เป็น) [feat. 2K & Saran]', artistName: 'Z9' },
    { name: 'คิด(แต่ไม่)ถึง (Same Page?)', artistName: 'Tilly Birds' }
];

const identity = (title, author) => Engine.parseTrackIdentity({ title, author });
const rank = (title, author) => chart.rankOf(identity(title, author));

let videoCount = 0;
function video(title, author) {
    const identifier = `chart${String(++videoCount).padStart(6, '0')}`;
    return { title, author, identifier, uri: `https://www.youtube.com/watch?v=${identifier}`, duration: 200, isStream: false };
}

function radioEngine(pool) {
    return new Engine({
        guildId: 'test-guild',
        queue: [],
        manager: {
            client: { user: { id: 'bot' } },
            search: async (query) => (query.includes('list=RD')
                ? { type: 'PLAYLIST', tracks: pool }
                : { type: 'SEARCH', tracks: [] })
        }
    });
}

test('chart ranks match the ways the same song is titled on YouTube', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
    t.mock.method(console, 'warn', () => {});
    t.mock.method(console, 'log', () => {});
    t.mock.method(Math, 'random', () => 0);
    // No subscription rows for test guilds.
    t.mock.method(require('../src/billing/subscriptionManager'), 'getTierConfig',
        () => ({ isSupporter: true, maxSongDuration: Infinity }));
    let payload = { feed: { results: FEED } };
    const fetchMock = t.mock.method(global, 'fetch', async () => ({ ok: true, json: async () => payload }));

    await chart.refresh(Engine.parseCatalogIdentity);

    await t.test('collaborators in either order', () => {
        assert.equal(rank('Lady Gaga, Bruno Mars - Die With A Smile (Official Music Video)', 'Lady Gaga'), 1);
        assert.equal(rank('Bruno Mars, Lady Gaga - Die With A Smile (Official Music Video)', 'Bruno Mars'), 1);
    });

    await t.test('accents dropped by the uploader', () => {
        assert.equal(rank('ROSE & Bruno Mars - APT. (Lyrics)', '7clouds'), 2);
        assert.equal(rank('ROSÉ & Bruno Mars - APT. (Official Music Video)', 'ROSÉ'), 2);
    });

    await t.test('hyphenated titles, including auto-generated Topic uploads', () => {
        assert.equal(rank('Taylor Swift - Anti-Hero (Official Music Video)', 'Taylor Swift'), 3);
        assert.equal(rank('Anti-Hero', 'Taylor Swift - Topic'), 3);
    });

    await t.test('K-pop label uploads that quote the song', () => {
        assert.equal(rank("Jung Kook (정국) 'Seven (feat. Latto)' Official MV", 'HYBE LABELS'), 4);
        assert.equal(rank("NewJeans (뉴진스) 'Ditto' Official MV (side A)", 'HYBE LABELS'), 6);
    });

    await t.test('a native-script artist credit with a romanised channel name', () => {
        assert.equal(rank('米津玄師 - KICK BACK / Kenshi Yonezu', 'Kenshi Yonezu 米津玄師'), 7);
    });

    await t.test('the right title by somebody else is not a match', () => {
        assert.equal(rank('Ditto', 'Other'), null);
        assert.equal(rank('Some Cover Band - Ditto', 'Some Cover Band'), null);
        assert.equal(rank('วงอื่น - เพลงไทย', 'วงอื่น'), null);
    });

    await t.test('Thai songs under either of their names', () => {
        assert.equal(rank('ศิลปิน - เพลงไทย', 'ศิลปิน'), 5);
        assert.equal(rank('Three Man Down - ข้างกัน (City) Feat.ออม TELEx TELEXs「Official Video」', 'ThreeManDownOfficial'), 8);
        assert.equal(rank('คิด(แต่ไม่)ถึง [Same Page?] - Tilly Birds |Official MV|', 'GeneLab'), 15);
        // The chart lists the English name; the video leads with the Thai one, and the other way round.
        assert.equal(rank("fellow fellow - ดาวหางฮัลเลย์ (Halley's Comet) [OFFICIAL VISUALIZER]", 'fellowfellowband'), 9);
        assert.equal(rank('Z9 - รักใครไม่เป็น (CURSE) [Official MV]', 'Z9'), 14);
    });

    await t.test('a guest the chart names in brackets', () => {
        assert.equal(rank('Mirrr - ขึ้นใจ (3am call) Feat. BLVCKHEART [Official MV]', 'Mirrr'), 13);
        assert.equal(rank('BLVCKHEART - ขึ้นใจ (3am call) [Official MV]', 'BLVCKHEART'), 13);
    });

    await t.test('an act with a Thai entry is Thai-market even for its English titles', () => {
        assert.equal(chart.entryOf(identity('PUN - DAY ONE', 'PUN')).thai, true);
        assert.equal(chart.entryOf(identity("fellow fellow - Halley's Comet", 'fellow fellow')).thai, true);
        assert.equal(chart.entryOf(identity('Taylor Swift - Anti-Hero', 'Taylor Swift')).thai, false);
    });

    await t.test('a Thai session is boosted by Thai-market entries only', () => {
        const engine = radioEngine([]);
        engine.recordTrackPlay(video('Tilly Birds - ถ้าเราเจอกันอีก (Until Then) |Official MV|', 'Tilly Birds'));
        const profile = engine.buildSessionProfile();
        assert.equal(profile.dominantScript, 'thai');
        const ranked = (title, author) => engine._scoreCandidates([], profile, null, 600, [video(title, author)]).thailandRank;

        assert.equal(ranked('Three Man Down - ข้างกัน (City) Feat.ออม TELEx TELEXs「Official Video」', 'ThreeManDownOfficial'), 8);
        assert.equal(ranked('PUN - DAY ONE', 'PUN'), 11);
        // International hits on the Thai chart belong to other sessions.
        assert.equal(ranked('Taylor Swift - Anti-Hero (Official Music Video)', 'Taylor Swift'), undefined);
        assert.equal(ranked("NewJeans (뉴진스) 'Ditto' Official MV (side A)", 'HYBE LABELS'), undefined);

        profile.dominantScript = 'latin';
        assert.equal(ranked('Taylor Swift - Anti-Hero (Official Music Video)', 'Taylor Swift'), 3);
        assert.equal(ranked('Three Man Down - ข้างกัน (City) Feat.ออม TELEx TELEXs「Official Video」', 'ThreeManDownOfficial'), undefined);
    });

    await t.test('autoplay prefers the charting song in a Thai session', async () => {
        const anchor = video('Tilly Birds - ถ้าเราเจอกันอีก (Until Then) |Official MV|', 'Tilly Birds');
        const notCharting = video('Only Monday - เพลงนอกชาร์ต (Official MV)', 'Only Monday');
        const charting = video('Three Man Down - ข้างกัน (City) Feat.ออม TELEx TELEXs「Official Video」', 'ThreeManDownOfficial');
        const engine = radioEngine([notCharting, charting]);
        engine.recordTrackPlay(anchor);

        assert.equal(await engine.findNextTrack(anchor), charting);
    });

    await t.test('autoplay prefers the charting song among real K-pop label uploads', async () => {
        const anchor = video("BTS (방탄소년단) 'Dynamite' Official MV", 'HYBE LABELS');
        const notCharting = video("SEVENTEEN (세븐틴) 'God of Music' Official MV", 'HYBE LABELS');
        const charting = video("NewJeans (뉴진스) 'Ditto' Official MV (side A)", 'HYBE LABELS');
        const engine = radioEngine([notCharting, charting]);
        engine.recordTrackPlay(anchor);

        const next = await engine.findNextTrack(anchor);
        assert.equal(next, charting);
        assert.equal(engine.buildSessionProfile().dominantScript, 'korean');
    });

    await t.test('a fresh snapshot is not downloaded again', async () => {
        await chart.refresh(Engine.parseCatalogIdentity);
        assert.equal(fetchMock.mock.callCount(), 1);
    });

    await t.test('a bad payload keeps the previous snapshot until it expires', async () => {
        t.mock.timers.tick(7 * HOUR);
        payload = { unexpected: true };
        await chart.refresh(Engine.parseCatalogIdentity);
        assert.equal(fetchMock.mock.callCount(), 2);
        assert.equal(rank('Taylor Swift - Anti-Hero', 'Taylor Swift'), 3);

        t.mock.timers.tick(42 * HOUR);
        assert.equal(rank('Taylor Swift - Anti-Hero', 'Taylor Swift'), null);
    });
});
