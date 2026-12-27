require('dotenv').config();
const http = require('http');
const url = require('url');
const os = require('os');
const fs = require('fs');
const crypto = require('crypto');
const cacheManager = require('../CacheManager');
const proxyManager = require('../helpers/proxyManager');
const youtubeCircuit = require('../helpers/youtubeCircuit');
const metadataSearch = require('../helpers/metadataSearch');
const ytDlpUpdater = require('../helpers/ytDlpUpdater');
const loudness = require('../helpers/loudness');
const VoiceWorker = require('./VoiceWorker');
const WarmStreams = require('./WarmStreams');

// Clear system proxy variables so yt-dlp always uses direct residential internet when no proxy configured
delete process.env.http_proxy;
delete process.env.https_proxy;
delete process.env.HTTP_PROXY;
delete process.env.HTTPS_PROXY;
delete process.env.all_proxy;
delete process.env.ALL_PROXY;

class AudioNodeServer {
    constructor() {
        this.port = parseInt(process.env.NODE_PORT || '2333', 10);
        this.id = process.env.NODE_ID || `node-${os.hostname()}`;
        this.name = process.env.NODE_NAME || `AudioNode-${this.port}`;
        this.authSecret = process.env.NODE_AUTH_SECRET || null;
        this.maxRooms = parseInt(process.env.NODE_MAX_ROOMS || process.env.MAX_TOTAL_STREAMS || '100', 10);
        this.maxFreeRooms = parseInt(process.env.NODE_MAX_FREE_ROOMS || process.env.MAX_FREE_STREAMS || String(this.maxRooms), 10);
        this.activeStreams = 0;
        this.isDraining = false;
        this.server = null;
        this.voiceWorker = null;
        this.lastCpuMeasure = { idle: 0, total: 0, time: Date.now() };
        this.warmStreams = new WarmStreams({
            open: (track, filter, bitrate) => cacheManager._spawnPipedStream(track, track.uri, 0, 100, false, null, filter, bitrate)
        });
    }

    _getCpuUsage() {
        const cpus = os.cpus();
        let totalIdle = 0;
        let totalTick = 0;
        for (const cpu of cpus) {
            for (const type of Object.keys(cpu.times)) {
                totalTick += cpu.times[type];
            }
            totalIdle += cpu.times.idle;
        }

        const now = Date.now();
        const deltaTotal = totalTick - (this.lastCpuMeasure.total || 0);
        const deltaIdle = totalIdle - (this.lastCpuMeasure.idle || 0);
        this.lastCpuMeasure = { idle: totalIdle, total: totalTick, time: now };

        let hostCpu = 0;
        if (deltaTotal > 0) {
            hostCpu = Math.max(0, Math.min(100, Math.round((1 - (deltaIdle / deltaTotal)) * 100)));
        }

        const procUsage = process.cpuUsage();
        const procPercent = ((procUsage.user + procUsage.system) / 1000 / Math.max(1, (process.uptime() * 1000))) * 100;

        return {
            host: `${hostCpu}%`,
            process: `${procPercent.toFixed(1)}%`,
            display: `${hostCpu}% (Host) • ${procPercent.toFixed(1)}% (Node)`
        };
    }

    _getSystemMemory() {
        const total = os.totalmem();
        const free = os.freemem();
        const used = total - free;
        return {
            totalMb: Math.round(total / (1024 * 1024)),
            usedMb: Math.round(used / (1024 * 1024)),
            percent: Math.round((used / total) * 100)
        };
    }

    _getDiskSpace() {
        try {
            const rootPath = process.platform === 'win32' ? process.cwd().slice(0, 3) : '/';
            if (fs.statfsSync) {
                const s = fs.statfsSync(rootPath);
                const totalBytes = Number(s.blocks) * Number(s.bsize);
                const freeBytes = Number(s.bavail) * Number(s.bsize);
                const usedBytes = totalBytes - freeBytes;
                return {
                    totalGb: (totalBytes / (1024 ** 3)).toFixed(1),
                    freeMb: Math.round(freeBytes / (1024 ** 2)),
                    usedGb: (usedBytes / (1024 ** 3)).toFixed(1),
                    percent: totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 100) : 0
                };
            }
        } catch {}
        return { totalGb: '5.0', freeMb: 1024, usedGb: '4.0', percent: 80 };
    }

    _getNetworkBandwidth() {
        let rxBytes = 0;
        let txBytes = 0;
        try {
            if (process.platform === 'linux' && fs.existsSync('/proc/net/dev')) {
                const lines = fs.readFileSync('/proc/net/dev', 'utf8').split('\n');
                for (const line of lines) {
                    if (line.includes(':') && !line.includes('lo:')) {
                        const parts = line.split(':')[1].trim().split(/\s+/);
                        rxBytes += parseInt(parts[0], 10) || 0;
                        txBytes += parseInt(parts[8], 10) || 0;
                    }
                }
            }
        } catch {}
        const usedGb = ((rxBytes + txBytes) / (1024 ** 3)).toFixed(2);
        const txGb = (txBytes / (1024 ** 3)).toFixed(2);
        const rxGb = (rxBytes / (1024 ** 3)).toFixed(2);
        const used = parseFloat(usedGb);
        const quotaGb = 800;
        const percent = Math.min(100, Math.round((used / quotaGb) * 100));
        return {
            usedGb: used,
            txGb: parseFloat(txGb),
            rxGb: parseFloat(rxGb),
            quotaGb,
            percent
        };
    }

    _checkAuth(req) {
        if (!this.authSecret) return true;
        const authHeader = req.headers['authorization'];
        if (authHeader && authHeader.startsWith('Bearer ')) {
            const token = authHeader.slice(7).trim();
            if (token === this.authSecret) return true;
        }
        const nodeSecret = req.headers['x-node-secret'];
        if (nodeSecret && nodeSecret.trim() === this.authSecret) return true;
        return false;
    }

    // HTTP streams plus voice sessions this node is playing to Discord itself.
    _activeRooms() {
        return this.activeStreams + (this.voiceWorker ? this.voiceWorker.sessionCount : 0);
    }

    _capabilities() {
        return this.voiceWorker ? ['stream', 'search', 'voice'] : ['stream', 'search'];
    }

    /** Downloads a track to the disk cache and measures its loudness. Resolves the volume factor. */
    async _cacheAndMeasure(track) {
        await cacheManager.prepareTrack(track, true);
        return loudness.gainFor(await cacheManager.measureLoudness(track.identifier));
    }

    _warmTrackStream(track, filter, bitrate) {
        if (this.isDraining || !track.identifier || cacheManager.isCached(track.identifier)) return;
        if (this.warmStreams.warm(track, filter, bitrate)) {
            console.log(`[AudioNode] Opening ahead of play: ${track.title ? `"${track.title}"` : track.identifier}`);
        }
    }

    /**
     * Opens an Ogg/WebM Opus stream for a track: straight from the disk cache when it is there,
     * otherwise a live pipe, caching the track in the background for next time.
     * The returned stream has kill(), streamType, and the track gains realSource/fallbackUri.
     */
    async _openTrackStream(track, seekSeconds = 0, filter = 'off', bitrate = '64k', volume = 100) {
        const identifier = track.identifier || crypto.createHash('md5').update(track.uri || '').digest('hex').slice(0, 20);
        track.identifier = identifier;
        if (!track.length && track.duration) track.length = track.duration * 1000;
        const targetPath = cacheManager.getTrackPath(identifier);
        const title = track.title || 'Track';
        // Bass boost runs its own normalizer, so a correction measured on the original would be wrong.
        const reportGain = (gain) => {
            if (filter !== 'bassboost' && typeof track.onGain === 'function') track.onGain(gain);
        };

        if (cacheManager.isCached(identifier)) {
            console.log(`[AudioNode] Disk Cache HIT for "${title}" (Instant 0ms start)`);
            const meta = cacheManager.getTrackMeta(identifier);
            if (meta && meta.realSource) {
                track.realSource = meta.realSource;
                if (meta.fallbackUri) track.fallbackUri = meta.fallbackUri;
            } else {
                track.realSource = (track.uri && track.uri.includes('soundcloud.com')) ? 'SoundCloud (Direct)' : 'YouTube (Direct)';
            }
            cacheManager.touch(identifier);
            if (meta && meta.loudness) {
                if (filter !== 'bassboost') track.gain = loudness.gainFor(meta.loudness);
            } else {
                cacheManager.measureLoudness(identifier).then(m => m && reportGain(loudness.gainFor(m))).catch(() => {});
            }
            return cacheManager._streamFromDisk(targetPath, seekSeconds, volume, null, filter, bitrate, identifier);
        }

        const warmed = seekSeconds === 0 && volume === 100 ? await this.warmStreams.claim(track, filter, bitrate) : null;
        const spawned = warmed || await cacheManager._spawnPipedStream(track, track.uri, seekSeconds, volume, false, null, filter, bitrate);
        // Delay background caching by 5s so it doesn't fight live stream for initial buffer
        if (seekSeconds === 0) {
            setTimeout(() => {
                this._cacheAndMeasure(track).then((gain) => {
                    if (cacheManager.isCached(identifier)) reportGain(gain);
                }).catch(() => {});
            }, 5000).unref();
        }
        return spawned;
    }

    _sendJson(res, statusCode, data) {
        const payload = JSON.stringify(data);
        res.writeHead(statusCode, {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(payload),
            'Cache-Control': 'no-cache, no-store'
        });
        res.end(payload);
    }

    async _handleSearch(req, res) {
        let body;
        try {
            let raw = '';
            for await (const chunk of req) {
                raw += chunk;
                if (raw.length > 16 * 1024) return this._sendJson(res, 413, { success: false, error: 'Request too large' });
            }
            body = JSON.parse(raw);
        } catch {
            return this._sendJson(res, 400, { success: false, error: 'Invalid JSON body' });
        }
        const { query, isPlaylist } = body || {};
        if (!metadataSearch.isValidQuery(query)) {
            return this._sendJson(res, 400, { success: false, error: 'Invalid query' });
        }
        // While YouTube refuses this node, answer at once so the bot moves on to its fallback.
        const isYouTube = /^ytsearch|youtube\.com|youtu\.be/i.test(query);
        if (isYouTube && youtubeCircuit.isOpen()) {
            return this._sendJson(res, 200, { success: true, data: null });
        }
        const limit = Math.max(1, Math.min(parseInt(body.limit, 10) || 25, 100));
        const data = await metadataSearch.runLocal(query, Boolean(isPlaylist), limit);
        return this._sendJson(res, 200, { success: true, data });
    }

    async start() {
        await proxyManager.init();
        ytDlpUpdater.startDaily();

        this.server = http.createServer(async (req, res) => {
            const parsedUrl = url.parse(req.url, true);
            const pathname = parsedUrl.pathname;

            if (req.method === 'OPTIONS') {
                res.writeHead(204, {
                    'Access-Control-Allow-Origin': '*',
                    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
                    'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-node-secret'
                });
                return res.end();
            }

            if (!this._checkAuth(req)) {
                return this._sendJson(res, 401, { success: false, error: 'Unauthorized: Invalid NODE_AUTH_SECRET' });
            }

            // Health & basic telemetry
            if (pathname === '/' || pathname === '/api/node/health') {
                return this._sendJson(res, 200, {
                    success: true,
                    id: this.id,
                    name: this.name,
                    status: this.isDraining ? 'draining' : 'online',
                    activeRooms: this._activeRooms(),
                    maxRooms: this.maxRooms,
                    maxFreeRooms: this.maxFreeRooms,
                    capabilities: this._capabilities(),
                    uptime: process.uptime()
                });
            }

            // Full telemetry for Controller NodeRouter
            if (pathname === '/api/node/stats') {
                const cpuUsage = this._getCpuUsage();
                const sysMem = this._getSystemMemory();
                const disk = this._getDiskSpace();
                const bandwidth = this._getNetworkBandwidth();
                const cache = cacheManager.getCacheStats();
                const mem = process.memoryUsage();
                const rssMb = Math.round(mem.rss / (1024 * 1024));
                const vpnSourceIp = proxyManager.getVpnSourceIp();
                const vpnPublicIp = proxyManager.lastExitIp || null;
                const vpnServerName = typeof proxyManager.getVpnServerName === 'function' ? proxyManager.getVpnServerName() : 'Direct';
                const isVpnActive = proxyManager.vpnEnabled && !!vpnSourceIp;

                return this._sendJson(res, 200, {
                    success: true,
                    id: this.id,
                    name: this.name,
                    status: this.isDraining ? 'draining' : 'online',
                    activeRooms: this._activeRooms(),
                    voiceSessions: this.voiceWorker ? this.voiceWorker.sessionCount : 0,
                    capabilities: this._capabilities(),
                    maxRooms: this.maxRooms,
                    maxFreeRooms: this.maxFreeRooms,
                    activeSpawns: typeof cacheManager.getActiveSpawns === 'function' ? cacheManager.getActiveSpawns() : 0,
                    maxSpawns: cacheManager.maxConcurrentSpawns || 2,
                    queuedSpawns: typeof cacheManager.getQueuedSpawnsCount === 'function' ? cacheManager.getQueuedSpawnsCount() : 0,
                    cpu: cpuUsage.display,
                    ram: `${rssMb} MB (Node)`,
                    hostRam: `${sysMem.usedMb}/${sysMem.totalMb} MB (${sysMem.percent}%)`,
                    disk: disk,
                    bandwidth: bandwidth,
                    cache: cache,
                    circuit: {
                        isOpen: youtubeCircuit.isOpen(),
                        reason: youtubeCircuit.lastReason || null,
                        cooldownSec: Math.max(0, Math.round((youtubeCircuit.openUntil - Date.now()) / 1000)),
                        status: youtubeCircuit.isOpen() ? 'OPEN' : 'CLOSED'
                    },
                    vpn: {
                        enabled: isVpnActive,
                        server: isVpnActive ? vpnServerName : 'DIRECT',
                        exitIp: vpnPublicIp,
                        interfaceIp: vpnSourceIp
                    },
                    uptime: process.uptime()
                });
            }

            // Node Action: Clear Cache
            if (pathname === '/api/node/cache/clear' && req.method === 'POST') {
                const resClear = cacheManager.clearAllCache();
                return this._sendJson(res, 200, { success: true, ...resClear });
            }

            // Node Action: Switch VPN
            if (pathname === '/api/node/vpn/switch' && req.method === 'POST') {
                const result = await proxyManager.switchVpnServer('next');
                const newExitIp = await proxyManager.fetchPublicExitIp(4000).catch(() => null);
                return this._sendJson(res, 200, { success: true, result, newExitIp });
            }

            // Node Action: Reset Circuit Breaker
            if (pathname === '/api/node/circuit/reset' && req.method === 'POST') {
                youtubeCircuit.reset();
                return this._sendJson(res, 200, { success: true });
            }

            // Pre-cache track endpoint: /api/node/precache?uri=...&identifier=...&title=...
            if (pathname === '/api/node/precache' && req.method === 'POST') {
                // url.parse has already decoded the query; decoding again breaks titles containing "%".
                const query = parsedUrl.query;
                const uri = query.uri;
                const title = query.title || 'Track';
                const identifier = query.identifier || (uri ? crypto.createHash('md5').update(uri).digest('hex').slice(0, 20) : null);
                if (uri && identifier && !cacheManager.isCached(identifier)) {
                    console.log(`[AudioNode] Background pre-caching next song: "${title}" (${identifier})`);
                    this._cacheAndMeasure({ uri, identifier, title }).catch(() => {});
                }
                return this._sendJson(res, 200, { success: true });
            }

            // Metadata lookup for the bot: POST /api/node/search { query, isPlaylist, limit }
            if (pathname === '/api/node/search' && req.method === 'POST') {
                return this._handleSearch(req, res);
            }

            // Stream audio endpoint: /api/node/stream?uri=...&seek=0&bitrate=64k&filter=off&volume=100
            if (pathname === '/api/node/stream' && req.method === 'GET') {
                req.setTimeout(0);
                res.setTimeout(0);
                if (req.socket) {
                    req.socket.setTimeout(0);
                    req.socket.setKeepAlive(true, 15000);
                }
                const query = parsedUrl.query;
                const uri = query.uri;
                if (!uri) {
                    return this._sendJson(res, 400, { success: false, error: 'Missing uri parameter' });
                }

                if (this.isDraining) {
                    return this._sendJson(res, 503, { success: false, error: 'Node is draining' });
                }

                const seekSeconds = parseFloat(query.seek || '0') || 0;
                const volume = parseInt(query.volume || '100', 10) || 100;
                const filter = query.filter || 'off';
                const bitrate = query.bitrate || '64k';
                const title = query.title || 'Track';
                const identifier = query.identifier || crypto.createHash('md5').update(uri).digest('hex').slice(0, 20);
                const duration = parseInt(query.duration || '0', 10) || 0;
                const isStream = query.isStream === 'true';

                this.activeStreams++;
                console.log(`[AudioNode] Stream requested: "${title}" (${uri}) (Active: ${this.activeStreams}/${this.maxRooms})`);

                let streamInstance = null;
                let isTerminated = false;

                const cleanup = () => {
                    if (isTerminated) return;
                    isTerminated = true;
                    this.activeStreams = Math.max(0, this.activeStreams - 1);
                    if (streamInstance && typeof streamInstance.kill === 'function') {
                        try { streamInstance.kill(); } catch {}
                    }
                    console.log(`[AudioNode] Stream terminated: "${title}" (${uri}) (Remaining: ${this.activeStreams})`);
                };

                req.on('close', cleanup);
                res.on('finish', cleanup);
                res.on('error', cleanup);

                try {
                    const track = { title, uri, identifier, duration, length: duration * 1000, isStream };
                    const spawned = await this._openTrackStream(track, seekSeconds, filter, bitrate, volume);

                    if (isTerminated) {
                        try { spawned.kill(); } catch {}
                        return;
                    }

                    streamInstance = spawned;

                    const contentType = spawned.streamType === 'webm/opus' ? 'audio/webm; codecs=opus' : 'audio/ogg; codecs=opus';
                    res.writeHead(200, {
                        'Content-Type': contentType,
                        'Transfer-Encoding': 'chunked',
                        'Cache-Control': 'no-cache, no-store',
                        'Connection': 'keep-alive',
                        'x-real-source': encodeURIComponent(track.realSource || 'YouTube (Direct)'),
                        'x-fallback-uri': encodeURIComponent(track.fallbackUri || '')
                    });

                    streamInstance.pipe(res);
                } catch (err) {
                    cleanup();
                    if (!res.headersSent) {
                        return this._sendJson(res, 500, { success: false, error: err.message });
                    }
                }
                return;
            }

            // Toggle drain mode
            if (pathname === '/api/node/drain' && req.method === 'POST') {
                this.isDraining = !this.isDraining;
                return this._sendJson(res, 200, {
                    success: true,
                    status: this.isDraining ? 'draining' : 'online'
                });
            }

            // Switch VPN profile
            if (pathname === '/api/node/vpn/switch' && req.method === 'POST') {
                const switchRes = await proxyManager.switchVpnServer('next');
                const newExitIp = await proxyManager.fetchPublicExitIp(4000).catch(() => null);
                return this._sendJson(res, 200, { success: true, result: switchRes, newExitIp });
            }

            // Live update config (name, maxRooms) from Controller Web Admin
            if (pathname === '/api/node/config' && req.method === 'POST') {
                let bodyRaw = '';
                req.on('data', chunk => bodyRaw += chunk);
                req.on('end', () => {
                    try {
                        const body = JSON.parse(bodyRaw || '{}');
                        if (body.name && typeof body.name === 'string') {
                            this.name = body.name.trim();
                        }
                        if (body.maxRooms && !isNaN(parseInt(body.maxRooms, 10))) {
                            this.maxRooms = Math.max(1, parseInt(body.maxRooms, 10));
                        }
                        if (body.maxFreeRooms !== undefined && !isNaN(parseInt(body.maxFreeRooms, 10))) {
                            this.maxFreeRooms = Math.min(Math.max(0, parseInt(body.maxFreeRooms, 10)), this.maxRooms);
                        }
                        console.log(`[AudioNode] Config updated live: Name="${this.name}", MaxRooms=${this.maxRooms}, MaxFreeRooms=${this.maxFreeRooms}`);
                        return this._sendJson(res, 200, {
                            success: true,
                            id: this.id,
                            name: this.name,
                            maxRooms: this.maxRooms,
                            maxFreeRooms: this.maxFreeRooms
                        });
                    } catch (err) {
                        return this._sendJson(res, 400, { success: false, error: err.message });
                    }
                });
                return;
            }

            return this._sendJson(res, 404, { success: false, error: 'Endpoint not found' });
        });

        this.server.requestTimeout = 0;
        this.server.timeout = 0;

        // Remote voice: the bot hands this node its voice sessions and the node sends audio to Discord.
        if ((process.env.NODE_VOICE || 'on').toLowerCase() !== 'off') {
            this.voiceWorker = new VoiceWorker({
                checkAuth: (req) => this._checkAuth(req),
                openTrackStream: (track, seek, filter, bitrate) => {
                    if (this.isDraining) return Promise.reject(new Error('Node is draining'));
                    return this._openTrackStream(track, seek, filter, bitrate, 100);
                },
                warmTrackStream: (track, filter, bitrate) => this._warmTrackStream(track, filter, bitrate)
            });
            this.voiceWorker.attach(this.server);
        }

        this.server.listen(this.port, '0.0.0.0', () => {
            const vpnIp = proxyManager.getVpnSourceIp();
            const exitIp = proxyManager.lastExitIp || vpnIp || 'Direct';
            console.log(`=======================================================`);
            console.log(`[AudioNode] Worker Server Online on port ${this.port}`);
            console.log(`[AudioNode] ID: ${this.id} | Name: ${this.name}`);
            console.log(`[AudioNode] VPN Egress: ${proxyManager.getVpnServerName()} (Exit IP: ${exitIp})`);
            console.log(`[AudioNode] Capacity: ${this.maxRooms} streams | Remote voice: ${this.voiceWorker ? 'ON' : 'OFF'}`);
            console.log(`=======================================================`);
        });
    }
}

if (require.main === module) {
    const nodeServer = new AudioNodeServer();
    nodeServer.start().catch((err) => {
        console.error('[AudioNode] Fatal startup error:', err);
        process.exit(1);
    });
}

module.exports = AudioNodeServer;
