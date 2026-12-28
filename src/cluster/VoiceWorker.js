const { WebSocketServer } = require('ws');

/**
 * Remote voice on an audio node, Lavalink-style.
 *
 * The bot keeps the Discord gateway; this worker owns the voice connection and the audio player.
 * The bot forwards VOICE_STATE_UPDATE / VOICE_SERVER_UPDATE here, and this worker asks the bot to
 * send gateway payloads (op 4) on its behalf. Frames are paced and sent from this machine, so a
 * busy or swapping controller host can no longer make playback stutter.
 *
 * Protocol (JSON over WebSocket at /api/node/voice, authenticated like every node endpoint):
 *   bot -> node: hello { userId, sids[] } | join { sid, guildId, channelId, selfDeaf, userId }
 *                voiceServer|voiceState { sid, data } | play { sid, playId, track, seek, filter, bitrate, volume }
 *                warm { sid, track, filter, bitrate } | stop|pause|unpause { sid } | volume { sid, volume } | leave { sid, silent }
 *   node -> bot: ready { sids[] } | sendPayload { sid, payload } | connState { sid, status, ping }
 *                playStarted { sid, playId, realSource, fallbackUri } | playFailed { sid, playId, error }
 *                playerState { sid, playId, status } | playerError { sid, playId, message }
 *
 * A session belongs to the socket that created it. If that socket drops, the session keeps playing
 * for RESUME_GRACE_MS so a reconnecting bot can claim it back by listing its sid in hello;
 * unclaimed sessions are torn down without leaving the channel (the bot may have moved voice home).
 */
const RESUME_GRACE_MS = 15000;
const STATS_INTERVAL_MS = 10000;
// A loudness correction that arrives mid-song is eased in rather than jumped to.
const GAIN_RAMP_MS = 6000;
const GAIN_STEP_MS = 100;

class VoiceWorker {
    /**
     * @param {object} opts
     * @param {(track, seek, filter, bitrate) => Promise<import('stream').Readable>} opts.openTrackStream
     *        May set track.gain (linear volume factor), or call track.onGain(gain) later once it is known.
     * @param {(track, filter, bitrate) => void} [opts.warmTrackStream] opens a stream ahead of its play
     * @param {(req) => boolean} opts.checkAuth
     * @param {object} [opts.voice] @discordjs/voice (injectable for tests)
     * @param {Function} [opts.createResource] (stream, volume, bitrate) => { resource, stream }
     */
    constructor(opts) {
        this.openTrackStream = opts.openTrackStream;
        this.warmTrackStream = opts.warmTrackStream || (() => {});
        this.checkAuth = opts.checkAuth;
        this.voice = opts.voice || require('@discordjs/voice');
        this.createResource = opts.createResource || require('../helpers/opusResource').createBufferedResource;
        this.graceMs = opts.graceMs ?? RESUME_GRACE_MS;
        this.sessions = new Map();
        this.wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
        this.wss.on('connection', (ws) => this._onSocket(ws));
        this._statsTimer = setInterval(() => this._sendStats(), STATS_INTERVAL_MS);
        if (this._statsTimer.unref) this._statsTimer.unref();
    }

    get sessionCount() {
        return this.sessions.size;
    }

    /** Hooks the worker onto an http.Server; other upgrade paths are refused. */
    attach(server, path = '/api/node/voice') {
        server.on('upgrade', (req, socket, head) => {
            const pathname = (req.url || '').split('?')[0];
            if (pathname !== path) {
                socket.destroy();
                return;
            }
            if (!this.checkAuth(req)) {
                socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
                socket.destroy();
                return;
            }
            this.wss.handleUpgrade(req, socket, head, (ws) => this.wss.emit('connection', ws, req));
        });
    }

    close() {
        clearInterval(this._statsTimer);
        for (const session of [...this.sessions.values()]) this._destroySession(session, true);
        for (const ws of this.wss.clients) ws.terminate();
        this.wss.close();
    }

    _onSocket(ws) {
        ws.isAlive = true;
        ws.on('pong', () => { ws.isAlive = true; });
        const heartbeat = setInterval(() => {
            if (!ws.isAlive) return ws.terminate();
            ws.isAlive = false;
            try { ws.ping(); } catch {}
        }, 15000);
        if (heartbeat.unref) heartbeat.unref();

        ws.on('message', (raw) => {
            let msg;
            try { msg = JSON.parse(raw.toString()); } catch { return; }
            try {
                this._handle(ws, msg);
            } catch (err) {
                console.error('[VoiceWorker] Message handling failed:', err.message);
            }
        });
        ws.on('close', () => {
            clearInterval(heartbeat);
            for (const session of this.sessions.values()) {
                if (session.ws === ws) this._orphan(session);
            }
        });
        ws.on('error', () => {});
    }

    _send(session, msg) {
        const ws = session.ws;
        if (ws && ws.readyState === 1) {
            try {
                ws.send(JSON.stringify({ ...msg, sid: session.sid }));
                return true;
            } catch {}
        }
        // The bot is away: keep track/player events (a song ending, an error) until it reclaims us.
        // Gateway payloads are not kept: a stale op 4 could move the bot after it recovered elsewhere.
        if (msg.op !== 'connState' && msg.op !== 'sendPayload' && session.outbox.length < 50) {
            session.outbox.push(msg);
        }
        return false;
    }

    _flush(session) {
        const queued = session.outbox.splice(0);
        for (const msg of queued) this._send(session, msg);
    }

    _handle(ws, msg) {
        if (msg.op === 'hello') {
            const claimed = [];
            for (const sid of Array.isArray(msg.sids) ? msg.sids : []) {
                const session = this.sessions.get(sid);
                if (!session) continue;
                if (session.orphanTimer) clearTimeout(session.orphanTimer);
                session.orphanTimer = null;
                session.ws = ws;
                claimed.push(sid);
            }
            ws.send(JSON.stringify({ op: 'ready', sids: claimed }));
            for (const sid of claimed) {
                const session = this.sessions.get(sid);
                this._send(session, { op: 'connState', status: session.connection.state.status, ping: session.connection.ping });
                this._flush(session);
            }
            return;
        }

        if (msg.op === 'join') return this._join(ws, msg);

        const session = this.sessions.get(msg.sid);
        if (!session) {
            // The bot is talking about a session this node no longer has: tell it so it can recover.
            if (msg.op !== 'leave' && msg.sid) {
                try { ws.send(JSON.stringify({ op: 'connState', sid: msg.sid, status: 'destroyed' })); } catch {}
            }
            return;
        }
        session.ws = ws;

        switch (msg.op) {
            case 'voiceServer':
                session.methods?.onVoiceServerUpdate(msg.data);
                break;
            case 'voiceState':
                session.methods?.onVoiceStateUpdate(msg.data);
                break;
            case 'play':
                this._play(session, msg).catch(err => console.error('[VoiceWorker] Play failed:', err.message));
                break;
            case 'warm':
                this.warmTrackStream(msg.track || {}, msg.filter || 'off', msg.bitrate || '64k');
                break;
            case 'stop':
                this._stopCurrent(session);
                break;
            case 'pause':
                // A player still buffering refuses to pause; hold the pause until audio starts.
                session.pauseRequested = true;
                session.player.pause();
                break;
            case 'unpause':
                session.pauseRequested = false;
                session.player.unpause();
                break;
            case 'volume':
                session.volume = Number(msg.volume) || 0;
                this._applyVolume(session);
                break;
            case 'leave':
                this._destroySession(session, Boolean(msg.silent));
                break;
        }
    }

    _join(ws, msg) {
        const existing = this.sessions.get(msg.sid);
        if (existing) {
            // Same session asked to move channels: let @discordjs/voice rejoin in place.
            existing.ws = ws;
            existing.connection.rejoin({ channelId: msg.channelId, selfDeaf: msg.selfDeaf !== false, selfMute: false });
            return;
        }

        const { joinVoiceChannel, createAudioPlayer, NoSubscriberBehavior, AudioPlayerStatus } = this.voice;
        const session = {
            sid: msg.sid,
            guildId: msg.guildId,
            ws,
            methods: null,
            silent: false,
            volume: 100,
            gain: 1,             // loudness correction of the current track
            gainTrackId: null,
            rampTimer: null,
            playId: null,        // newest play request
            activePlayId: null,  // play whose audio is on the player; its natural end is reported
            stream: null,
            resource: null,
            pauseRequested: false,
            orphanTimer: null,
            outbox: [],
            destroyed: false
        };

        const adapterCreator = (methods) => {
            session.methods = methods;
            return {
                sendPayload: (payload) => (session.silent ? false : this._send(session, { op: 'sendPayload', payload })),
                destroy: () => { session.methods = null; }
            };
        };

        session.connection = joinVoiceChannel({
            channelId: msg.channelId,
            guildId: msg.guildId,
            group: msg.sid,
            selfDeaf: msg.selfDeaf !== false,
            selfMute: false,
            adapterCreator
        });

        session.player = createAudioPlayer({
            behaviors: {
                noSubscriber: NoSubscriberBehavior.Play,
                maxMissedFrames: parseInt(process.env.MAX_MISSED_FRAMES || '350', 10)
            }
        });
        session.connection.subscribe(session.player);

        session.connection.on('stateChange', (oldState, newState) => {
            if (newState.status === oldState.status) return;
            this._send(session, { op: 'connState', status: newState.status, ping: session.connection.ping });
            if (newState.status === 'destroyed') this._forget(session);
        });
        session.connection.on('error', (err) => console.error(`[VoiceWorker] Voice connection error (${session.guildId}):`, err.message));

        session.player.on('stateChange', (oldState, newState) => {
            if (newState.status === oldState.status) return;
            const playId = session.activePlayId;
            if (playId === null) return;
            if (newState.status === AudioPlayerStatus.Idle) {
                session.activePlayId = null;
                this._releaseStream(session);
            } else if (newState.status === AudioPlayerStatus.Playing && session.pauseRequested) {
                session.player.pause();
                return;
            }
            this._send(session, { op: 'playerState', playId, status: newState.status });
        });
        session.player.on('error', (err) => {
            const playId = session.activePlayId;
            session.activePlayId = null;
            const msgText = err && err.message ? err.message : String(err);
            if (/aborted|premature close|destroyed/i.test(msgText)) {
                // A source that died mid-song ends it; the bot advances on idle as it would locally.
                if (playId !== null) this._send(session, { op: 'playerState', playId, status: 'idle' });
                return;
            }
            if (playId !== null) this._send(session, { op: 'playerError', playId, message: msgText });
        });

        this.sessions.set(session.sid, session);
        console.log(`[VoiceWorker] Voice session ${session.sid} joined guild ${session.guildId} (channel ${msg.channelId})`);
    }

    async _play(session, msg) {
        const playId = msg.playId;
        session.playId = playId;
        session.pauseRequested = false;
        this._stopCurrent(session);
        if (typeof msg.volume === 'number') session.volume = msg.volume;

        const track = msg.track || {};
        const trackId = track.identifier || track.uri || null;
        track.onGain = (gain) => {
            if (session.destroyed || session.playId !== playId) return;
            if (session.activePlayId === playId) this._rampGain(session, gain);
            else track.gain = gain;
        };
        const bitrate = msg.bitrate || '64k';
        let source;
        try {
            source = await this.openTrackStream(track, Number(msg.seek) || 0, msg.filter || 'off', bitrate);
        } catch (err) {
            if (!session.destroyed && session.playId === playId) {
                this._send(session, { op: 'playFailed', playId, error: err.message || String(err) });
            }
            return;
        }

        if (session.destroyed || session.playId !== playId) {
            try { source.kill ? source.kill() : source.destroy(); } catch {}
            return;
        }

        const { resource, stream } = this.createResource(source, session.volume, bitrate);
        session.stream = stream;
        session.resource = resource;
        // Seeking reopens the same track: keep the correction it already has.
        if (typeof track.gain === 'number') session.gain = track.gain;
        else if (session.gainTrackId !== trackId) session.gain = 1;
        session.gainTrackId = trackId;
        if (session.gain !== 1) this._applyVolume(session);
        session.activePlayId = playId;
        this._send(session, {
            op: 'playStarted',
            playId,
            realSource: track.realSource || null,
            fallbackUri: track.fallbackUri || null
        });
        session.player.play(resource);
    }

    _applyVolume(session) {
        if (session.resource && session.resource.volume) {
            session.resource.volume.setVolume(Math.max(0, session.volume / 100) * session.gain);
        }
    }

    _rampGain(session, target) {
        clearInterval(session.rampTimer);
        const from = session.gain;
        const steps = GAIN_RAMP_MS / GAIN_STEP_MS;
        let step = 0;
        session.rampTimer = setInterval(() => {
            step++;
            // Even steps in decibels sound even to the ear.
            session.gain = step >= steps ? target : from * Math.pow(target / from, step / steps);
            this._applyVolume(session);
            if (step >= steps) clearInterval(session.rampTimer);
        }, GAIN_STEP_MS);
        if (session.rampTimer.unref) session.rampTimer.unref();
    }

    _stopCurrent(session) {
        clearInterval(session.rampTimer);
        // Clear first: an idle caused by the bot's own command is not a track ending.
        session.activePlayId = null;
        try { session.player.stop(true); } catch {}
        this._releaseStream(session);
    }

    _releaseStream(session) {
        if (session.stream) {
            try { session.stream.kill(); } catch {}
        }
        session.stream = null;
        session.resource = null;
    }

    _orphan(session) {
        if (session.orphanTimer || session.destroyed) return;
        session.ws = null;
        session.orphanTimer = setTimeout(() => {
            console.warn(`[VoiceWorker] Session ${session.sid} was not reclaimed in ${this.graceMs}ms; tearing it down`);
            this._destroySession(session, true);
        }, this.graceMs);
        if (session.orphanTimer.unref) session.orphanTimer.unref();
    }

    _destroySession(session, silent) {
        if (session.destroyed) return;
        session.destroyed = true;
        session.silent = silent;
        if (session.orphanTimer) clearTimeout(session.orphanTimer);
        session.orphanTimer = null;
        this._stopCurrent(session);
        try { session.player.removeAllListeners(); } catch {}
        try {
            // Silent teardown never touches the channel: the bot may already be connected from elsewhere.
            if (session.connection.state.status !== 'destroyed') session.connection.destroy(!silent);
        } catch {}
        this._forget(session);
    }

    _forget(session) {
        if (this.sessions.get(session.sid) === session) {
            this.sessions.delete(session.sid);
            console.log(`[VoiceWorker] Voice session ${session.sid} closed (guild ${session.guildId})`);
        }
    }

    _sendStats() {
        for (const session of this.sessions.values()) {
            this._send(session, { op: 'connState', status: session.connection.state.status, ping: session.connection.ping });
        }
    }
}

module.exports = VoiceWorker;
