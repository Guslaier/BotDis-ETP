const { execFile } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const proxyManager = require('./proxyManager');
const youtubeCircuit = require('./youtubeCircuit');

/**
 * yt-dlp metadata lookups (searches, playlists, single links). The bot sends them to an audio node
 * when one is up, because one lookup can stall the small bot host for seconds; the node runs the
 * same code. runLocal() is used on the node, and on the bot when no node can take the lookup.
 */
const binPath = path.resolve(__dirname, process.platform === 'win32' ? '../../bin/yt-dlp.exe' : '../../bin/yt-dlp');
const cookiesPath = path.resolve(__dirname, '../../cookies.txt');
const MAX_CONCURRENT = 2; // yt-dlp child processes at once, to preserve RAM

const agent = new http.Agent({ keepAlive: true, maxSockets: 8, keepAliveMsecs: 15000 });
const waiting = [];
let active = 0;
let binChecked = false;

function ensureExecutable() {
    if (binChecked) return;
    binChecked = true;
    if (process.platform !== 'win32' && fs.existsSync(binPath)) {
        try { fs.chmodSync(binPath, 0o755); } catch {}
    }
}

function slimTrackRawData(d) {
    if (!d || typeof d !== 'object') return d;
    if (d._type === 'playlist' && Array.isArray(d.entries)) {
        return {
            _type: 'playlist',
            title: d.title,
            entries: d.entries.map(slimTrackRawData)
        };
    }
    return {
        id: d.id,
        identifier: d.identifier,
        title: d.title,
        uploader: d.uploader,
        channel: d.channel,
        author: d.author,
        artist: d.artist,
        extractor: d.extractor,
        extractor_key: d.extractor_key,
        url: d.url,
        webpage_url: d.webpage_url,
        uri: d.uri,
        duration: d.duration,
        length: d.length,
        thumbnail: d.thumbnail || (Array.isArray(d.thumbnails) && d.thumbnails.length ? d.thumbnails[d.thumbnails.length - 1].url : null),
        is_live: d.is_live,
        live_status: d.live_status
    };
}

function isSoundCloud(query) {
    return query.includes('soundcloud.com') || query.startsWith('scsearch');
}

/** Only links and search prefixes: anything else could be read by yt-dlp as an option. */
function isValidQuery(query) {
    return typeof query === 'string' && query.length <= 2000 && /^(https?:\/\/|(yt|sc)search\d*:)/i.test(query);
}

function buildArgs(query, isPlaylist, itemLimit) {
    const args = ['-J', '--no-warnings', '--socket-timeout', '6', '--js-runtimes', 'node'];
    const isSearch = query.startsWith('ytsearch') || query.startsWith('scsearch');
    if (isPlaylist || isSearch) {
        args.push('--flat-playlist');
        if (isPlaylist) args.push('--playlist-items', `1:${itemLimit}`, '--no-playlist-reverse');
    } else {
        args.push('--no-playlist');
    }

    if (!isSoundCloud(query)) {
        const netArgs = proxyManager.getNetworkArgs();
        if (netArgs.length > 0) args.push(...netArgs);
        else if (process.env.USE_IPV6 === 'true') args.push('--force-ipv6');
        if (fs.existsSync(cookiesPath)) args.push('--cookies', cookiesPath);
    }
    args.push(query);
    return args;
}

function execute(query, isPlaylist, itemLimit) {
    return new Promise((resolve) => {
        const activeProxy = (!isSoundCloud(query) && !proxyManager.isVpnActive()) ? proxyManager.getYouTubeProxy() : null;
        const startTime = Date.now();
        ensureExecutable();
        execFile(binPath, buildArgs(query, isPlaylist, itemLimit), {
            maxBuffer: 16 * 1024 * 1024,
            timeout: isPlaylist ? 25000 : 10000,
            killSignal: 'SIGKILL',
            windowsHide: true
        }, (err, stdout, stderr) => {
            const outputErr = (stderr || '') + (err?.message || '');
            if (youtubeCircuit.constructor.isBotBlock(outputErr)) {
                youtubeCircuit.recordFailure(outputErr);
            }
            if (err || !stdout) {
                if (activeProxy) proxyManager.reportFailure(activeProxy, outputErr);
                else if (proxyManager.isVpnActive()) proxyManager.reportVpnFailure(outputErr);
                return resolve(null);
            }
            try {
                const data = slimTrackRawData(JSON.parse(stdout));
                if (activeProxy) proxyManager.reportSuccess(activeProxy, Date.now() - startTime);
                resolve(data);
            } catch {
                if (activeProxy) proxyManager.reportFailure(activeProxy, 'JSON parse error');
                resolve(null);
            }
        });
    });
}

/** Runs the lookup on this machine. Resolves null when nothing was found or the source refused. */
async function runLocal(query, isPlaylist = false, itemLimit = 25) {
    if (!isValidQuery(query)) return null;
    if (active >= MAX_CONCURRENT) await new Promise(resolve => waiting.push(resolve));
    active++;
    try {
        return await execute(query, isPlaylist, itemLimit);
    } finally {
        active--;
        const next = waiting.shift();
        if (next) next();
    }
}

/** Runs the lookup on an audio node. Rejects only when the node could not answer. */
function runOnNode(node, query, isPlaylist = false, itemLimit = 25) {
    return new Promise((resolve, reject) => {
        const body = JSON.stringify({ query, isPlaylist, limit: itemLimit });
        const req = http.request({
            hostname: node.host,
            port: node.port || 2333,
            path: '/api/node/search',
            method: 'POST',
            agent,
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(body),
                'x-node-secret': process.env.NODE_AUTH_SECRET || ''
            }
        }, (res) => {
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('error', reject);
            res.on('end', () => {
                clearTimeout(timer);
                if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
                try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')).data || null); } catch (err) { reject(err); }
            });
        });
        const timer = setTimeout(() => req.destroy(new Error('search timed out')), isPlaylist ? 30000 : 15000);
        if (timer.unref) timer.unref();
        req.on('error', (err) => { clearTimeout(timer); reject(err); });
        req.end(body);
    });
}

async function lookup(query, isPlaylist = false, itemLimit = 25) {
    const nodeRouter = require('../cluster/NodeRouter');
    const node = nodeRouter.selectSearchNode();
    if (node) {
        try {
            return await runOnNode(node, query, isPlaylist, itemLimit);
        } catch (err) {
            nodeRouter.reportSearchFailure(node.id);
            console.warn(`[Search] Node "${node.name}" could not run the lookup (${err.message}); running it on the bot`);
        }
    }
    return runLocal(query, isPlaylist, itemLimit);
}

module.exports = { lookup, runLocal, runOnNode, isValidQuery, slimTrackRawData };
