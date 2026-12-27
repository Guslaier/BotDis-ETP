const { test, mock, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_PORT = '0';
process.env.NODE_AUTH_SECRET = 'test-secret';
process.env.ENABLE_VPN = 'false';
process.env.ENABLE_FREE_PROXY = 'false';

const proxyManager = require('../src/helpers/proxyManager');
const cacheManager = require('../src/CacheManager');
const circuit = require('../src/helpers/youtubeCircuit');
const search = require('../src/helpers/metadataSearch');
const router = require('../src/cluster/NodeRouter');
const QueueManager = require('../src/QueueManager');
const AudioNodeServer = require('../src/cluster/AudioNodeServer');
const ytDlpUpdater = require('../src/helpers/ytDlpUpdater');

const app = new AudioNodeServer();
let node;
const savedNodes = router.nodes;

before(async () => {
    mock.method(console, 'log', () => {});
    mock.method(proxyManager, 'init', async () => {});
    app.port = 0;
    await app.start();
    if (!app.server.listening) await new Promise(r => app.server.once('listening', r));
    node = { id: 'n1', name: 'n1', type: 'remote', host: '127.0.0.1', port: app.server.address().port, status: 'online', search: true };
});
afterEach(() => { mock.restoreAll(); mock.method(console, 'log', () => {}); router.nodes = savedNodes; circuit.reset(); });
after(() => {
    app.voiceWorker?.close();
    app.server.closeAllConnections();
    app.server.close();
});

const post = (path, body, secret = 'test-secret') => fetch(`http://127.0.0.1:${node.port}${path}`, { method: 'POST', body, headers: { 'x-node-secret': secret } });

test('titles containing "%" can be cached ahead', async () => {
    const seen = [];
    mock.method(cacheManager, 'prepareTrack', async (track) => { seen.push(track.title); return null; });
    const q = new URLSearchParams({ uri: 'https://y.test/1', identifier: 'pct-title', title: '100% เพลง + more' });
    assert.equal((await post(`/api/node/precache?${q}`)).status, 200);
    assert.deepEqual(seen, ['100% เพลง + more']);
});

test('the search endpoint needs the secret and refuses anything yt-dlp could read as an option', async () => {
    assert.equal((await post('/api/node/search', '{}', 'wrong')).status, 401);
    for (const query of ['--exec=id', 'file:///etc/passwd', '', null]) {
        assert.equal((await post('/api/node/search', JSON.stringify({ query }))).status, 400, String(query));
    }
    assert.equal((await post('/api/node/search', 'not json')).status, 400);
    assert.equal((await post('/api/node/search', 'x'.repeat(20000))).status, 413);
});

test('while YouTube refuses the node it answers at once instead of trying', async () => {
    mock.method(circuit, 'isOpen', () => true);
    const res = await post('/api/node/search', JSON.stringify({ query: 'ytsearch5:x' }));
    assert.deepEqual(await res.json(), { success: true, data: null });
});

test('the bot sends lookups to a node, and does them itself when the node cannot answer', async () => {
    mock.method(console, 'warn', () => {});
    router.nodes = new Map([['n1', node]]);
    assert.equal(router.selectSearchNode(), node);
    const found = { id: 'a', title: 'A', duration: 5 };
    const served = mock.method(app, '_handleSearch', (req, res) => { req.resume(); app._sendJson(res, 200, { success: true, data: found }); });
    assert.deepEqual(await search.lookup('ytsearch5:x'), found);
    assert.equal(served.mock.callCount(), 1);

    router.reportSearchFailure('n1');
    assert.equal(router.selectSearchNode(), null, 'rested after a failure');
    node.searchCooldownUntil = 0;
    const down = { ...node, port: 1 };
    router.nodes = new Map([['n1', down]]);
    assert.equal(await search.lookup('not-a-valid-query'), null); // refused locally, without running yt-dlp
    assert.ok(down.searchCooldownUntil > Date.now());
});

test('a pasted link starts opening while its details load; results are cached', async () => {
    const lookups = mock.method(search, 'lookup', async () => ({ id: 'abcdefghijk', title: 'T', webpage_url: 'https://www.youtube.com/watch?v=abcdefghijk', duration: 100 }));
    const manager = new QueueManager({});
    const warmed = [];
    const player = { warmUp: (t, now) => warmed.push([t.identifier, t.uri, Boolean(now)]) };
    const link = 'https://youtu.be/abcdefghijk?si=1';
    const result = await manager.search(link, { player });
    assert.deepEqual(warmed, [['abcdefghijk', 'https://www.youtube.com/watch?v=abcdefghijk', false]]);
    assert.equal(result.tracks[0].identifier, 'abcdefghijk');
    await manager.search(link, {});
    assert.equal(lookups.mock.callCount(), 1);
});

test('yt-dlp updates once a day at four', () => {
    let runs = 0;
    const at = (d, h) => ytDlpUpdater.checkDaily(new Date(2026, 0, d, h, 5), () => runs++);
    at(1, 3); at(1, 4); at(1, 4); at(1, 5); at(2, 4);
    assert.equal(runs, 2);
});
