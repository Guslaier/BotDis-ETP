const { test, mock, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../src/helpers/autoplayEngine');
const chart = require('../src/helpers/thailandChart');
const subscriptionManager = require('../src/billing/subscriptionManager');

const START = 1_800_000_000_000;

beforeEach(() => {
    // Hermetic: no chart download, no subscription rows written for test guilds, no random pick.
    mock.method(chart, 'refresh', async () => {});
    mock.method(subscriptionManager, 'getTierConfig', () => ({ isSupporter: true, maxSongDuration: Infinity }));
    mock.method(Math, 'random', () => 0);
    mock.method(console, 'log', () => {});
    mock.method(console, 'warn', () => {});
});

afterEach(() => {
    mock.restoreAll();
    mock.timers.reset();
});

let nextId = 0;
function yt(title, author, extra = {}) {
    const identifier = `v${String(++nextId).padStart(10, '0')}`;
    return {
        title,
        author,
        identifier,
        uri: `https://www.youtube.com/watch?v=${identifier}`,
        duration: 200,
        isStream: false,
        ...extra
    };
}

function makeEngine(search) {
    const calls = [];
    const player = {
        guildId: 'test-guild',
        queue: [],
        manager: {
            client: { user: { id: 'bot' } },
            search: async (query, options) => {
                calls.push({ query, options });
                return search(query, options);
            }
        }
    };
    return { engine: new Engine(player), calls };
}

const isRadio = query => query.includes('list=RD');
const identity = (title, author) => Engine.parseTrackIdentity({ title, author });

test('ordinary words in a song title are not format tags', () => {
    for (const title of [
        'Oasis - Live Forever (Official Video)',
        'Taylor Swift - Long Live',
        'Portugal. The Man - Live in the Moment',
        'P!nk - Cover Me In Sunshine',
        'The Killers - Run For Cover',
        'Diana Ross - Chain Reaction'
    ]) {
        assert.deepEqual([...Engine.detectVibeTags(title)], [], title);
    }
});

test('real format tags are still detected', () => {
    const tags = title => [...Engine.detectVibeTags(title)];
    assert.deepEqual(tags('Adele - Hello (Live at the NRJ Awards)'), ['live']);
    assert.deepEqual(tags('Coldplay - Fix You - Live'), ['live']);
    assert.deepEqual(tags('YOASOBI - Idol / THE FIRST TAKE'), ['live']);
    assert.deepEqual(tags('ปาล์มมี่ - นาฬิกาเรือนเก่า Live'), ['live']);
    assert.deepEqual(tags('Perfect - Ed Sheeran (Cover)'), ['cover_karaoke']);
    assert.deepEqual(tags('Shape of You cover by J.Fla'), ['cover_karaoke']);
    assert.deepEqual(tags('ทรงอย่างแบด cover'), ['cover_karaoke']);
    assert.deepEqual(tags('BTS Dynamite MV Reaction'), ['non_music']);
});

test('K-pop "Artist \'Song\' MV" titles on label channels yield artist and song', () => {
    const bts = identity("BTS (방탄소년단) 'Dynamite' Official MV", 'HYBE LABELS');
    assert.equal(bts.artist, 'bts');
    assert.equal(bts.canonicalTitle, 'dynamite');
    assert.equal(bts.label, 'hybe labels');

    const jk = identity("Jung Kook (정국) 'Seven (feat. Latto)' Official MV", 'HYBE LABELS');
    assert.equal(jk.artist, 'jung kook');
    assert.equal(jk.canonicalTitle, 'seven');

    const ive = identity("IVE 아이브 'LOVE DIVE' MV", 'STARSHIP');
    assert.equal(ive.artist, 'ive');
    assert.equal(ive.canonicalTitle, 'love dive');

    const twice = identity('TWICE "The Feels" M/V', 'JYP Entertainment');
    assert.equal(twice.artist, 'twice');
    assert.equal(twice.canonicalTitle, 'the feels');

    const iu = identity('[MV] IU(아이유) _ Blueming(블루밍)', '1theK (원더케이)');
    assert.equal(iu.artist, 'iu');
    assert.equal(iu.canonicalTitle, 'blueming');
});

test('Japanese corner-quoted titles keep the song instead of dropping it', () => {
    const idol = identity('YOASOBI「アイドル」 Official Music Video', 'Ayase / YOASOBI');
    assert.equal(idol.artist, 'yoasobi');
    assert.equal(idol.canonicalTitle, 'アイドル');

    // Two songs by one act must not collapse into the same "already played" title.
    const yoru = identity('YOASOBI「夜に駆ける」 Official Music Video', 'Ayase / YOASOBI');
    assert.notEqual(yoru.canonicalTitle, idol.canonicalTitle);

    const lisa = identity('LiSA『紅蓮華』 -MUSiC CLiP-', 'LiSA Official YouTube');
    assert.equal(lisa.artist, 'lisa');
    assert.equal(lisa.canonicalTitle, '紅蓮華');

    // 「…」 after "TVアニメ" names the show, not the song.
    const tieIn = identity('TVアニメ「推しの子」主題歌 / YOASOBI「アイドル」', 'Ayase / YOASOBI');
    assert.equal(tieIn.artist, 'yoasobi');
    assert.equal(tieIn.canonicalTitle, 'アイドル');

    assert.equal(Engine.detectScripts('YOASOBI「アイドル」 Official Music Video').primary, 'japanese');
});

test('hyphenated names are not split into artist and song', () => {
    const topic = identity('Anti-Hero', 'Taylor Swift - Topic');
    assert.equal(topic.artist, 'taylor swift');
    assert.equal(topic.canonicalTitle, 'anti hero');

    const blink = identity('blink-182 - All The Small Things (Official Music Video)', 'blink-182');
    assert.equal(blink.artist, 'blink-182');
    assert.equal(blink.canonicalTitle, 'all the small things');

    // A tight hyphen still splits when the uploader is one side of it, or a side is Thai.
    assert.equal(identity('Coldplay-Yellow', 'Coldplay').canonicalTitle, 'yellow');
    assert.equal(identity('Bodyslam-ความเชื่อ', 'genierock').canonicalTitle, 'ความเชื่อ');
});

test('the common "Artist - Song" shapes still parse as before', () => {
    const thai = identity('Three Man Down - ฝนตกไหม (Official MV)', 'Three Man Down');
    assert.equal(thai.artist, 'three man down');
    assert.equal(thai.canonicalTitle, 'ฝนตกไหม');

    const quoted = identity("Guns N' Roses - Sweet Child O' Mine (Official Music Video)", 'Guns N Roses');
    assert.equal(quoted.artist, "guns n' roses");
    assert.equal(quoted.canonicalTitle, 'sweet child o mine');

    const collab = identity('Lady Gaga, Bruno Mars - Die With A Smile (Official Music Video)', 'Lady Gaga');
    assert.deepEqual(collab.artists, ['lady gaga', 'bruno mars']);
    assert.equal(collab.canonicalTitle, 'die with a smile');
});

test('"ft" and "feat" split credits only as words, not inside names', () => {
    assert.equal(identity('Taylor Swift - Shake It Off', 'Taylor Swift').artist, 'taylor swift');
    assert.deepEqual(identity('Daft Punk - Get Lucky (Official Audio)', 'Daft Punk').artists, ['daft punk']);
    assert.equal(identity('Anastacia - Left Outside Alone', 'Anastacia').canonicalTitle, 'left outside alone');

    assert.deepEqual(identity('Artist A ft. Artist B - Song', 'Artist A').artists, ['artist a', 'artist b']);
    assert.deepEqual(identity('Artist A feat.Artist B - Song', 'Artist A').artists, ['artist a', 'artist b']);
    assert.deepEqual(identity('ILLSLICK Feat. DM - เพลงหนึ่ง', 'ILLSLICK').artists, ['illslick', 'dm']);
});

test('a featured guest or a VEVO channel does not flip artist and song', () => {
    for (const author of ['Maroon5VEVO', '7clouds']) {
        const parsed = identity('Maroon 5 - Girls Like You ft. Cardi B (Official Music Video)', author);
        assert.equal(parsed.artist, 'maroon 5', author);
        assert.equal(parsed.canonicalTitle, 'girls like you', author);
    }

    // An unbracketed guest credit is not part of the song's name: both uploads are the same song.
    assert.equal(
        identity('Daft Punk - Get Lucky (Official Audio) ft. Pharrell Williams, Nile Rodgers', 'Daft Punk').canonicalTitle,
        identity('Daft Punk - Get Lucky', 'Daft Punk').canonicalTitle
    );

    // A joint credit on the right still names the artists; Thai "Song - Artist" order still holds.
    assert.equal(identity('Together - Artist A x Artist B', 'Some Channel').artist, 'artist a');
    const thai = identity('ชื่อเพลง - ศิลปิน feat. แขกรับเชิญ', 'Some Channel');
    assert.equal(thai.artist, 'ศิลปิน');
    assert.equal(thai.canonicalTitle, 'ชื่อเพลง');
});

test('a separator stranded by removing "Official MV" is not left on the artist', () => {
    const parsed = identity('คิดถึง - Bodyslam | Official MV', 'genierock');
    assert.equal(parsed.artist, 'bodyslam');
    assert.equal(parsed.canonicalTitle, 'คิดถึง');
});

test('decorative or Thai quotes do not trigger the quoted-title parser', () => {
    const decorated = identity('วันนี้ปีที่แล้ว - PiXXiE「Official MV」', 'LIT ENTERTAINMENT');
    assert.equal(decorated.artist, 'pixxie');
    assert.equal(decorated.canonicalTitle, 'วันนี้ปีที่แล้ว');

    const thaiQuoted = identity('เพลง "รักแรกพบ" Tattoo Colour', 'smallroom');
    assert.notEqual(thaiQuoted.artist, 'เพลง');
    assert.ok(thaiQuoted.canonicalTitle.includes('รักแรกพบ'));

    const nickname = identity('Dwayne "The Rock" Johnson - Face Off', 'WWE');
    assert.equal(nickname.canonicalTitle, 'face off');
});

test('a shouted trailing LIVE is a tag, an all-caps title is not', () => {
    assert.deepEqual([...Engine.detectVibeTags('Song Title LIVE')], ['live']);
    assert.deepEqual([...Engine.detectVibeTags('TAYLOR SWIFT - LONG LIVE')], []);
});

test('label markets match whole label names only', () => {
    const market = (title, author) => Engine.classifyTrack({ title, author });
    assert.equal(market('Band - Song', 'Awesome Records').primary, 'latin');
    assert.equal(market('NONT TANONT - Melt | Official MV', 'LOVEiS+ ENTERTAINMENT').primary, 'thai');
    assert.equal(market('[MV] IU _ Blueming', '1theK').primary, 'korean');
});

test('market is inferred from who released a track, never from words in its title', () => {
    const market = (title, author) => Engine.classifyTrack({ title, author });

    for (const [title, author] of [
        ['Twice As Nice - Some Band', 'Some Band'],
        ['Savoir aimer - Florent Pagny', 'Florent Pagny'],
        ['Much Ado About Nothing - Waxahatchee', 'Waxahatchee'],
        ['Suga Free - Why U Bullshittin', 'Suga Free'],
        ['Coldplay X BTS - My Universe (Official Video)', 'Coldplay']
    ]) {
        assert.equal(market(title, author).primary, 'latin', title);
    }

    assert.equal(market('Dynamite', 'BTS').primary, 'korean');
    assert.equal(market('SEVENTEEN - God of Music', 'SEVENTEEN').primary, 'korean');
    assert.equal(market('ROSÉ & Bruno Mars - APT. (Official Music Video)', 'ROSÉ').primary, 'korean');
    assert.equal(market("Jung Kook (정국) 'Seven (feat. Latto)' Official MV", 'HYBE LABELS').primary, 'korean');
    assert.equal(market('Fanfare', 'TWICE JAPAN OFFICIAL YouTube Channel').primary, 'korean');
    assert.equal(market('Ado - Show', 'Ado').primary, 'japanese');
    assert.equal(market('Vaundy - Kaiju no Hanauta / THE FIRST TAKE', 'THE FIRST TAKE').primary, 'japanese');

    const inferred = market('Dynamite', 'BTS');
    assert.equal(inferred.inferred, true);
    assert.equal(inferred.textPrimary, 'latin');
    assert.deepEqual([...inferred.scripts], ['korean']);
});

test('a Thai label marks an English-titled release as Thai, but only ever as a bonus', () => {
    const { engine } = makeEngine(async () => ({ tracks: [] }));
    const candidate = yt('PUN - SAD MOVIE [Official MV]', 'GMM GRAMMY OFFICIAL');
    const info = Engine.classifyTrack(candidate);
    assert.equal(info.primary, 'thai');
    assert.equal(info.soft, true);

    const scoreIn = (dominantScript, weights) => engine._scoreCandidateEntry({
        track: candidate,
        identity: Engine.parseTrackIdentity(candidate),
        baseRankScore: 20,
        sourceCount: 1,
        minHop: 1
    }, { ...engine.buildSessionProfile(), dominantScript, scriptWeights: new Map(weights) });

    const plainEnglish = yt('Some Band - Sad Movie', 'Some Band');
    const plainIn = (dominantScript, weights) => engine._scoreCandidateEntry({
        track: plainEnglish,
        identity: Engine.parseTrackIdentity(plainEnglish),
        baseRankScore: 20,
        sourceCount: 1,
        minHop: 1
    }, { ...engine.buildSessionProfile(), dominantScript, scriptWeights: new Map(weights) });

    // Thai session: preferred over an unrelated English title.
    assert.ok(scoreIn('thai', [['thai', 1]]) > plainIn('thai', [['thai', 1]]));
    // English session: judged exactly like any other English title, never as a foreign script.
    assert.equal(scoreIn('latin', [['latin', 1]]), plainIn('latin', [['latin', 1]]));
});

test('replaying the same track (loop) teaches the engine nothing new', () => {
    const { engine } = makeEngine(async () => ({ tracks: [] }));
    const song = yt('Artist A - Song One', 'Artist A');
    for (let i = 0; i < 5; i++) engine.recordTrackPlay(song);
    assert.deepEqual(engine.recentArtists, ['artist a']);
    assert.equal(engine.anchors.length, 1);

    const auto = yt('Artist B - Song Two', 'Artist B', { isAutoplay: true });
    for (let i = 0; i < 6; i++) engine.recordTrackPlay(auto);
    assert.equal(engine.consecutiveAutoplayCount, 1);
    assert.deepEqual(engine.recentArtists, ['artist a', 'artist b']);

    // Looping an autoplay pick must not look like a long autoplay chain and wipe the anchors.
    engine.recordTrackPlay(yt('Artist C - Song Three', 'Artist C'));
    assert.equal(engine.anchors.length, 2);
});

test('a track that failed to play is not a skip and stays eligible through another upload', () => {
    const { engine } = makeEngine(async () => ({ tracks: [] }));
    engine.recordTrackPlay(yt('Artist A - Anchor', 'Artist A'));

    const broken = yt('Artist B - Blocked Song (Official MV)', 'Artist B', { isAutoplay: true });
    engine.recordTrackPlay(broken);
    engine.recordTrackFailure(broken);

    assert.equal(engine.skippedTracks.length, 0);
    assert.equal(engine.buildSessionProfile().skippedArtists.size, 0);
    assert.equal(engine.consecutiveAutoplayCount, 0);
    assert.deepEqual(engine.recentArtists, ['artist a']);

    // The dead upload is never offered again, but the same song elsewhere is.
    assert.equal(engine._isFreshCandidate(broken, null, 600), false);
    assert.equal(engine._isFreshCandidate(yt('Artist B - Blocked Song (Lyrics)', 'Lyric Channel'), null, 600), true);

    // A real early skip is still learned from.
    const disliked = yt('Artist D - Disliked', 'Artist D', { isAutoplay: true });
    engine.recordTrackPlay(disliked);
    assert.equal(engine.recordTrackOutcome(disliked, 5000, true).isEarlySkip, true);
    assert.ok(engine.buildSessionProfile().skippedArtists.has('artist d'));
});

test('failure of an older track does not undo the one now playing', () => {
    const { engine } = makeEngine(async () => ({ tracks: [] }));
    const first = yt('Artist A - First', 'Artist A');
    const second = yt('Artist B - Second', 'Artist B');
    engine.recordTrackPlay(first);
    engine.recordTrackPlay(second);
    engine.recordTrackFailure(first);
    assert.deepEqual(engine.recentArtists, ['artist a', 'artist b']);
    assert.equal(engine._isFreshCandidate(yt('Artist B - Second (Lyrics)', 'Lyric Channel'), null, 600), false);
});

test('early-skip penalties fade after an hour', (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: START });
    const { engine } = makeEngine(async () => ({ tracks: [] }));
    engine.recordTrackPlay(yt('Artist A - Anchor', 'Artist A'));
    const skipped = yt('Artist B - Skipped', 'Artist B', { isAutoplay: true });
    engine.recordTrackPlay(skipped);
    engine.recordTrackOutcome(skipped, 3000, true);
    assert.ok(engine.buildSessionProfile().skippedArtists.has('artist b'));

    t.mock.timers.tick(61 * 60 * 1000);
    assert.equal(engine.buildSessionProfile().skippedArtists.has('artist b'), false);
});

test('a radio that failed to load is retried after a short wait, not cached as empty', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: START });
    const anchor = yt('Artist A - Anchor', 'Artist A');
    const pool = [
        yt('Artist B - Radio One', 'Artist B'),
        yt('Artist C - Radio Two', 'Artist C'),
        yt('Artist D - Radio Three', 'Artist D')
    ];
    let blocked = true;
    const { engine, calls } = makeEngine(async (query) => {
        if (!isRadio(query)) return { type: 'SEARCH', tracks: [] };
        // A blocked extraction degrades to the seed video alone.
        return blocked ? { type: 'TRACK', tracks: [anchor] } : { type: 'PLAYLIST', tracks: pool };
    });
    engine.recordTrackPlay(anchor);

    assert.equal(await engine.findNextTrack(anchor), null);
    const radioCallsWhileBlocked = calls.filter(c => isRadio(c.query)).length;
    assert.ok(radioCallsWhileBlocked >= 1);

    // Recovered upstream, but inside the retry window nothing is hammered.
    blocked = false;
    await engine.findNextTrack(anchor);
    assert.equal(calls.filter(c => isRadio(c.query)).length, radioCallsWhileBlocked);

    t.mock.timers.tick(3 * 60 * 1000 + 1);
    const next = await engine.findNextTrack(anchor);
    assert.ok(next, 'radio is fetched again once the retry window has passed');
    assert.ok(pool.includes(next));
    assert.equal(next.isAutoplay, true);
});

test('a throwing radio fetch still lets the keyword fallback run', async () => {
    const anchor = yt('Artist A - Anchor', 'Artist A');
    const found = yt('Artist A - Another Song', 'Artist A');
    const { engine, calls } = makeEngine(async (query) => {
        if (isRadio(query)) throw new Error('yt-dlp exploded');
        return { type: 'SEARCH', tracks: [found] };
    });
    engine.recordTrackPlay(anchor);

    assert.equal(await engine.findNextTrack(anchor), found);
    const fallback = calls.find(c => !isRadio(c.query));
    assert.equal(fallback.query, 'artist a song');
    assert.equal(fallback.options.results, 10);
});

test('the fallback moves on to the next query when the first has nothing fresh', async () => {
    const sc = (title, author, n) => ({
        title,
        author,
        identifier: `sc-track-${n}`,
        uri: `https://soundcloud.com/x/${n}`,
        realSource: 'SoundCloud',
        duration: 200,
        isStream: false
    });
    const older = sc('Artist A - Song One', 'Artist A', 1);
    const newest = sc('Artist B - Song Two', 'Artist B', 2);
    const fresh = sc('Artist A - Song Three', 'Artist A', 3);
    const { engine, calls } = makeEngine(async (query) => {
        if (query === 'artist b song') return { type: 'SEARCH', tracks: [newest] };
        if (query === 'artist a song') return { type: 'SEARCH', tracks: [older, fresh] };
        return { type: 'SEARCH', tracks: [] };
    });
    engine.recordTrackPlay(older);
    engine.recordTrackPlay(newest);

    assert.equal(await engine.findNextTrack(newest), fresh);
    assert.deepEqual(calls.map(c => c.query), ['artist b song', 'artist a song']);
});

test('a pool of nothing but compilations loses to a real song from the fallback search', async () => {
    const anchor = yt('Artist A - Anchor', 'Artist A');
    const pool = [
        yt('Best Pop Songs Playlist 2026', 'Mix Channel'),
        yt('Top Hits Full Album', 'Mix Channel'),
        yt('Chill Mixtape Vol. 3', 'Mix Channel')
    ];
    const real = yt('Artist A - Another Song', 'Artist A');
    const { engine } = makeEngine(async (query) => {
        if (query.includes('list=RDAMVM')) return { type: 'SEARCH', tracks: [] };
        return isRadio(query) ? { type: 'PLAYLIST', tracks: pool } : { type: 'SEARCH', tracks: [real] };
    });
    engine.recordTrackPlay(anchor);
    // Something else played in between, so the anchor's artist is no longer on cooldown.
    engine.recordTrackPlay(yt('Artist Z - Interlude', 'Artist Z', { isAutoplay: true }));

    assert.equal(await engine.findNextTrack(anchor), real);
});

test('a healthy pool does not trigger a fallback search', async () => {
    const anchor = yt('Artist A - Anchor', 'Artist A');
    const pool = [yt('Artist B - Radio One', 'Artist B'), yt('Artist C - Radio Two', 'Artist C')];
    const { engine, calls } = makeEngine(async (query) => (isRadio(query)
        ? { type: 'PLAYLIST', tracks: pool }
        : { type: 'SEARCH', tracks: [] }));
    engine.recordTrackPlay(anchor);

    assert.equal(await engine.findNextTrack(anchor), pool[0]);
    assert.equal(calls.every(c => isRadio(c.query)), true);
});

test('an English-titled request follows the market of its own radio', async () => {
    const anchor = yt('Tilly Birds - Same Page? (Official MV)', 'Tilly Birds');
    const english = yt('Some Band - English Song', 'Some Band');
    const thaiSongs = Array.from({ length: 8 }, (_, i) => yt(`ศิลปิน${i} - เพลงไทยเพลงที่${i} (Official MV)`, `ศิลปิน${i}`));
    const { engine } = makeEngine(async (query) => (isRadio(query)
        ? { type: 'PLAYLIST', tracks: [english, ...thaiSongs] }
        : { type: 'SEARCH', tracks: [] }));
    engine.recordTrackPlay(anchor);
    assert.equal(engine.buildSessionProfile().dominantScript, 'latin');

    const next = await engine.findNextTrack(anchor);
    assert.equal(engine.buildSessionProfile().dominantScript, 'thai');
    assert.ok(thaiSongs.includes(next), `picked "${next.title}"`);
});

test('an English radio leaves an English request in the English market', async () => {
    const anchor = yt('Dua Lipa - Levitating (Official Music Video)', 'Dua Lipa');
    const pool = Array.from({ length: 8 }, (_, i) => yt(`Pop Artist ${i} - Pop Song ${i}`, `Pop Artist ${i}`));
    pool.push(yt('ศิลปิน - เพลงไทยเพลงหนึ่ง', 'ศิลปิน'));
    const { engine } = makeEngine(async (query) => (isRadio(query)
        ? { type: 'PLAYLIST', tracks: pool }
        : { type: 'SEARCH', tracks: [] }));
    engine.recordTrackPlay(anchor);

    const next = await engine.findNextTrack(anchor);
    assert.equal(engine.buildSessionProfile().dominantScript, 'latin');
    assert.equal(next, pool[0]);
});

test('a native-script artist takes the romanised name from the bracket beside it', () => {
    const seven = identity("정국 (Jung Kook) 'Seven (feat. Latto)' Official MV", 'HYBE LABELS');
    assert.equal(seven.artist, 'jung kook');
    assert.equal(seven.canonicalTitle, 'seven');

    const ost = identity('[도깨비 OST Part 1] 찬열, 펀치 (CHANYEOL, PUNCH) - Stay With Me MV', 'STONE MUSIC');
    assert.deepEqual(ost.artists, ['chanyeol', 'punch']);
    assert.equal(ost.canonicalTitle, 'stay with me');

    // The bracket after a Latin name is its native spelling, not a second artist.
    assert.equal(identity("BTS (방탄소년단) 'Dynamite' Official MV", 'HYBE LABELS').artist, 'bts');
    // A bracket that is not a name leaves the native artist alone.
    assert.equal(identity('米津玄師 (2018) - Lemon', '米津玄師').artist, '米津玄師');
});

test('guest and soundtrack notes are not part of a Thai song title', () => {
    const guest = identity('Three Man Down - ข้างกัน (City) Feat.ออม TELEx TELEXs |Official MV|', 'GeneLab');
    assert.equal(guest.artist, 'three man down');
    assert.equal(guest.canonicalTitle, 'ข้างกัน');

    const soundtrack = identity('รักแรก (First Love) Ost.รักแรกโคตรลืมยาก - NONT TANONT', 'LOVEiS');
    assert.equal(soundtrack.artist, 'nont tanont');
    assert.equal(soundtrack.canonicalTitle, 'รักแรก');

    assert.equal(identity('ศิลปิน - เพลงหนึ่ง เพลงประกอบละคร เรื่องหนึ่ง', 'ศิลปิน').canonicalTitle, 'เพลงหนึ่ง');
});

test('a band whose name ends in a format word keeps its name', () => {
    for (const [title, author] of [
        ['Bedroom Audio - ไม่บอกเธอ Ost.Hormones (Official MV)', 'CRISPY SOUND OFFICIAL'],
        ['ไม่บอกเธอ - Bedroom Audio', 'Bedroom Audio Official'],
        ['ไม่บอกเธอ - Bedroom Audio', 'CRISPY SOUND OFFICIAL']
    ]) {
        const parsed = identity(title, author);
        assert.equal(parsed.artist, 'bedroom audio', `${title} [${author}]`);
        assert.equal(parsed.canonicalTitle, 'ไม่บอกเธอ', `${title} [${author}]`);
    }
    assert.equal(Engine.parseCatalogIdentity({ title: 'ไม่บอกเธอ', author: 'Bedroom Audio' }).artist, 'bedroom audio');

    // On the song side a bare trailing "Audio" is still only a format note.
    assert.equal(identity('The Weeknd - Blinding Lights Audio', 'Some Channel').canonicalTitle, 'blinding lights');
    assert.equal(identity('The Weeknd - Blinding Lights (Official Audio)', 'TheWeekndVEVO').canonicalTitle, 'blinding lights');
});

test('full-width Latin in Japanese uploads is read like ASCII', () => {
    const ado = identity('Ａｄｏ　－　うっせぇわ　｜　Ｏｆｆｉｃｉａｌ　ＭＶ', 'Ado');
    assert.equal(ado.artist, 'ado');
    assert.equal(ado.canonicalTitle, 'うっせぇわ');

    // "A × B" is a joint credit; "SPY×FAMILY" is one name.
    assert.deepEqual(identity('DAOKO × Kenshi Yonezu “Fireworks” MUSIC VIDEO', 'Daoko').artists, ['daoko', 'kenshi yonezu']);
    assert.equal(identity('Official髭男dism - Mixed Nuts / SPY×FAMILY OP', 'Official髭男dism').canonicalTitle, 'mixed nuts');

    // 「ＭＶ」 is decoration, not the quoted song.
    const senbon = identity('「ＭＶ」　千本桜　WhiteFlame feat 初音ミク', 'WhiteFlame official');
    assert.equal(senbon.artist, 'whiteflame');
    assert.match(senbon.canonicalTitle, /^千本桜/);
});

test('a kanji-only title belongs to a Japanese session', async () => {
    const anchor = yt('YOASOBI「アイドル」 Official Music Video', 'Ayase / YOASOBI');
    const english = yt('Some Band - English Song', 'Some Band');
    const kanji = yt('残響散歌 - 架空歌手', '架空歌手');
    const { engine } = makeEngine(async (query) => (isRadio(query)
        ? { type: 'PLAYLIST', tracks: [english, kanji] }
        : { type: 'SEARCH', tracks: [] }));
    engine.recordTrackPlay(anchor);

    assert.equal(await engine.findNextTrack(anchor), kanji);
});

test('played history is long enough that a long session does not loop back early', () => {
    const { engine } = makeEngine(async () => ({ tracks: [] }));
    const first = yt('Artist 0 - Song 0', 'Artist 0');
    engine.recordTrackPlay(first);
    for (let i = 1; i <= 120; i++) {
        engine.recordTrackPlay(yt(`Artist ${i} - Song ${i}`, `Artist ${i}`, { isAutoplay: true }));
    }
    assert.equal(engine._isFreshCandidate(first, null, 600), false);
});

test('an English request after a Thai autoplay run drops the Thai seed instead of mixing radios', async () => {
    const thaiSeed = yt('ILLSLICK - ก้อนหิน (New Single 2013) + Lyrics', 'ILLSLICK');
    const englishSeed = yt('you can be king again', 'Lauren Aquilina');
    const thaiPool = Array.from({ length: 8 }, (_, i) => yt(`แร็ปเปอร์${i} - เพลงแร็ปไทย${i} (Official MV)`, `แร็ปเปอร์${i}`));
    const englishPool = Array.from({ length: 8 }, (_, i) => yt(`Pop Artist ${i} - Pop Song ${i}`, `Pop Artist ${i}`));
    const thaiId = Engine.extractVideoId(thaiSeed);
    const { engine } = makeEngine(async (query) => {
        if (!isRadio(query)) return { type: 'SEARCH', tracks: [] };
        return { type: 'PLAYLIST', tracks: query.includes(thaiId) ? thaiPool : englishPool };
    });

    engine.recordTrackPlay(thaiSeed);
    for (let i = 0; i < 3; i++) engine.recordTrackPlay({ ...thaiPool[i], isAutoplay: true });
    engine.recordTrackPlay(englishSeed);
    assert.equal(engine.anchors.length, 2);

    for (let i = 0; i < 5; i++) {
        const next = await engine.findNextTrack(englishSeed);
        assert.ok(englishPool.includes(next), `picked "${next.title}"`);
        engine.recordTrackPlay(next);
    }
    assert.deepEqual(engine.anchors.map(a => a.id), [Engine.extractVideoId(englishSeed)]);
    assert.equal(engine.buildSessionProfile().dominantScript, 'latin');
});

test('anchors from the same market are kept together', async () => {
    const first = yt('BOWKYLION - นาฬิกาทราย (sign) [Official MV]', 'BOWKYLION');
    const second = yt('PURPEECH - กลัวว่าฉันจะไม่เสียใจ (Fear) [Official MV]', 'PURPEECH');
    const pool = Array.from({ length: 8 }, (_, i) => yt(`ศิลปิน${i} - เพลงไทยเพลงที่${i} (Official MV)`, `ศิลปิน${i}`));
    const { engine } = makeEngine(async (query) => (isRadio(query)
        ? { type: 'PLAYLIST', tracks: pool }
        : { type: 'SEARCH', tracks: [] }));
    engine.recordTrackPlay(first);
    engine.recordTrackPlay(second);
    await engine.findNextTrack(second);
    assert.equal(engine.anchors.length, 2);
});

test('fan-made AMV edits are treated as remixes, not the song itself', () => {
    for (const title of ['Hold On Anime Music Video', 'Rewrite the Stars Amv', 'Mahoutsukai no Yome「AMV」- Scars To Your Beautiful']) {
        assert.ok(Engine.detectVibeTags(title).has('remix_mod'), title);
    }
    assert.ok(!Engine.detectVibeTags('Camvas - Some Song').has('remix_mod'));
});
