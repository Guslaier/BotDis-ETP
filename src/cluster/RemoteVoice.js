const EventEmitter = require('events');
const crypto = require('crypto');
const WebSocket = require('ws');
const { adapterFor } = require('../helpers/voiceHandover');

/**
 * Bot side of remote voice (see VoiceWorker for the protocol).
 *
 * A RemoteVoiceSession stands in for a local VoiceConnection + AudioPlayer pair. Its `connection`
 * and `player` expose the subset of the @discordjs/voice API that Player uses (state.status,
 * status events, entersState(), play/stop/pause/unpause, ping, destroy), so Player drives local
 * and remote voice through the same code. The bot keeps the Discord gateway: it relays op 4
 * for the node and forwards the voice state/server updates Discord sends back.
 */

const STATUS = {
    Signalling: 'signalling',
    Connecting: 'connecting',
    Ready: 'ready',
    Disconnected: 'disconnected',
    Destroyed: 'destroyed',
    Idle: 'idle',
    Buffering: 'buffering',
    Playing: 'playing',
    Paused: 'paused'
};

const RECONNECT_DELAYS_MS = [500, 1000, 2000, 3000, 5000];
// How long a session waits for its node to come back before Player moves voice home.
const LINK_LOST_GRACE_MS = 10000;
const PLAY_START_TIMEOUT_MS = 60000;

class StatusEmitter extends EventEmitter {
    constructor(initial) {
        super();
        this.state = { status: initial };
        // Player attaches several listeners per session; this is not a leak.
        this.setMaxListeners(50);
    }

    _setStatus(status) {
        if (this.state.status === status) return;
        const oldState = this.state;
        this.state = { status };
        this.emit('stateChange', oldState, this.state);
        this.emit(status, oldState, this.state);
    }
}

class RemoteVoiceConnection extends StatusEmitter {
    constructor(session) {
        super(STATUS.Signalling);
        this._session = session;
        this.ping = { ws: undefined, udp: undefined };
    }

    destroy() {
        if (this.state.status === STATUS.Destroyed) return;
        this._session._leave();
        this._setStatus(STATUS.Destroyed);
    }
}

class RemoteAudioPlayer extends StatusEmitter {
    constructor(session) {
        super(STATUS.Idle);
        this._session = session;
        this._playSeq = 0;
        this._playId = null;
        this._pending = null;
    }

    /**
     * Asks the node to play a track. Resolves once the node has its stream open and audio queued;
     * rejects if the node could not open one. Superseded requests reject with `superseded`.
     */
    playRemote({ track, seek = 0, filter = 'off', bitrate = '64k', volume = 100 }) {
        this._rejectPending('superseded');
        const playId = ++this._playSeq;
        this._playId = playId;
        this._setStatus(STATUS.Buffering);

        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                if (this._pending && this._pending.playId === playId) {
                    this._pending = null;
                    reject(new Error('Remote node did not start playback in time'));
                }
            }, PLAY_START_TIMEOUT_MS);
            if (timer.unref) timer.unref();
            this._pending = { playId, resolve, reject, timer };

            const sent = this._session._send({
                op: 'play',
                playId,
                track: serializeTrack(track),
                seek,
                filter,
                bitrate,
                volume
            });
            if (!sent) this._rejectPending('Remote voice node is unreachable');
        });
    }

    stop() {
        this._rejectPending('superseded');
        if (this.state.status === STATUS.Idle) return false;
        this._playId = null;
        this._session._send({ op: 'stop' });
        this._setStatus(STATUS.Idle);
        return true;
    }

    pause() {
        if (this.state.status !== STATUS.Playing && this.state.status !== STATUS.Buffering) return false;
        this._session._send({ op: 'pause' });
        this._setStatus(STATUS.Paused);
        return true;
    }

    unpause() {
        if (this.state.status !== STATUS.Paused) return false;
        this._session._send({ op: 'unpause' });
        this._setStatus(STATUS.Playing);
        return true;
    }

    setVolume(volumePercent) {
        this._session._send({ op: 'volume', volume: volumePercent });
    }

    _rejectPending(reason) {
        const pending = this._pending;
        if (!pending) return;
        this._pending = null;
        clearTimeout(pending.timer);
        pending.reject(new Error(reason));
    }

    _handle(msg) {
        if (msg.playId === undefined || msg.playId !== this._playId) return;
        switch (msg.op) {
            case 'playStarted': {
                const pending = this._pending;
                if (pending && pending.playId === msg.playId) {
                    this._pending = null;
                    clearTimeout(pending.timer);
                    pending.resolve({ realSource: msg.realSource, fallbackUri: msg.fallbackUri });
                }
                break;
            }
            case 'playFailed':
                this._playId = null;
                this._rejectPending(msg.error || 'Remote node failed to open the stream');
                this._setStatus(STATUS.Idle);
                break;
            case 'playerState':
                if (msg.status === STATUS.Playing) {
                    // A pause sent while the node was still buffering wins over its late "playing".
                    if (this.state.status !== STATUS.Paused) this._setStatus(STATUS.Playing);
                } else if (msg.status === STATUS.Idle) {
                    this._playId = null;
                    this._setStatus(STATUS.Idle);
                }
                break;
            case 'playerError':
                this._playId = null;
                this.emit('error', new Error(msg.message || 'Remote audio player error'));
                break;
        }
    }
}

function serializeTrack(track) {
    if (!track) return {};
    return {
        uri: track.uri,
        title: track.title || '',
        author: track.author || '',
        identifier: track.identifier || '',
        duration: track.duration || (track.length ? Math.round(track.length / 1000) : 0),
        isStream: Boolean(track.isStream || track.isLive)
    };
}

/**
 * One WebSocket per audio node, shared by every guild playing there.
 */
class NodeVoiceLink extends EventEmitter {
    constructor(node, userId) {
        super();
        this.node = node;
        this.userId = userId;
        this.sessions = new Map();
        this.ws = null;
        this.ready = false;
        this._attempt = 0;
        this._reconnectTimer = null;
        this._closed = false;
        this._connect();
    }

    _connect() {
        if (this._closed) return;
        const url = `ws://${this.node.host}:${this.node.port || 2333}/api/node/voice`;
        const ws = new WebSocket(url, {
            headers: { 'x-node-secret': process.env.NODE_AUTH_SECRET || '' },
            handshakeTimeout: 5000,
            perMessageDeflate: false
        });
        this.ws = ws;

        ws.on('open', () => {
            this._attempt = 0;
            ws.send(JSON.stringify({ op: 'hello', userId: this.userId, sids: [...this.sessions.keys()] }));
        });
        ws.on('message', (raw) => {
            let msg;
            try { msg = JSON.parse(raw.toString()); } catch { return; }
            if (msg.op === 'ready') {
                this.ready = true;
                const claimed = new Set(msg.sids || []);
                for (const session of [...this.sessions.values()]) {
                    if (session._joined && !claimed.has(session.sid)) {
                        session._lost('remote node no longer has this voice session');
                    } else {
                        session._linkUp();
                    }
                }
                return;
            }
            const session = this.sessions.get(msg.sid);
            if (session) {
                session._handle(msg);
            } else if (msg.sid && msg.op !== 'connState') {
                // A session we gave up on (voice moved home): make the node drop it without leaving.
                this._sendRaw({ op: 'leave', sid: msg.sid, silent: true });
            }
        });
        ws.on('close', () => this._onDown());
        ws.on('error', () => {});
    }

    _onDown() {
        const wasReady = this.ready;
        this.ready = false;
        this.ws = null;
        if (wasReady) console.warn(`[RemoteVoice] Link to node "${this.node.name}" lost; reconnecting...`);
        for (const session of this.sessions.values()) session._linkDown();
        if (this._closed) return;
        const delay = RECONNECT_DELAYS_MS[Math.min(this._attempt++, RECONNECT_DELAYS_MS.length - 1)];
        this._reconnectTimer = setTimeout(() => this._connect(), delay);
        if (this._reconnectTimer.unref) this._reconnectTimer.unref();
    }

    _sendRaw(msg) {
        if (!this.ready || !this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
        try {
            this.ws.send(JSON.stringify(msg));
            return true;
        } catch {
            return false;
        }
    }

    close() {
        this._closed = true;
        if (this._reconnectTimer) clearTimeout(this._reconnectTimer);
        if (this.ws) {
            try { this.ws.terminate(); } catch {}
        }
    }
}

class RemoteVoiceSession {
    /**
     * @param {NodeVoiceLink} link
     * @param {object} opts { guild, channelId, selfDeaf, onLost(reason) }
     */
    constructor(link, { guild, channelId, selfDeaf = true, onLost = null }) {
        this.link = link;
        this.node = link.node;
        this.guildId = guild.id;
        this.channelId = channelId;
        this.selfDeaf = selfDeaf;
        this.sid = crypto.randomBytes(8).toString('hex');
        this.onLost = onLost;
        this.connection = new RemoteVoiceConnection(this);
        this.player = new RemoteAudioPlayer(this);
        this._joined = false;
        this._ended = false;
        this._lostTimer = null;
        this._outbox = [];

        // discord.js routes this guild's voice updates for the bot user to these methods.
        this.adapter = adapterFor(guild)({
            onVoiceServerUpdate: (data) => this._send({ op: 'voiceServer', data }),
            onVoiceStateUpdate: (data) => this._send({ op: 'voiceState', data }),
            destroy: () => {
                // The gateway shard went away: the voice session cannot outlive it.
                this.adapter = null;
                if (!this._ended) this.connection.destroy();
            }
        });

        link.sessions.set(this.sid, this);
        if (link.ready) this._linkUp();
        else this._linkDown();
    }

    _send(msg) {
        if (this._ended) return false;
        if (this.link._sendRaw({ ...msg, sid: this.sid })) return true;
        // Link briefly down: keep the command for when this session is claimed back.
        if (this._joined && this._outbox.length < 50) {
            this._outbox.push(msg);
            return true;
        }
        return false;
    }

    /** Best effort: asks the node to start opening a song that is about to be played. */
    warm({ track, filter = 'off', bitrate = '64k' }) {
        if (this._ended || !this._joined) return false;
        return this.link._sendRaw({ op: 'warm', sid: this.sid, track: serializeTrack(track), filter, bitrate });
    }

    _linkUp() {
        if (this._ended) return;
        if (this._lostTimer) {
            clearTimeout(this._lostTimer);
            this._lostTimer = null;
        }
        if (!this._joined) {
            this._joined = this.link._sendRaw({
                op: 'join',
                sid: this.sid,
                guildId: this.guildId,
                channelId: this.channelId,
                selfDeaf: this.selfDeaf,
                userId: this.link.userId
            });
        }
        if (this._joined && this._outbox.length > 0) {
            const queued = this._outbox.splice(0);
            for (const msg of queued) this.link._sendRaw({ ...msg, sid: this.sid });
        }
    }

    _linkDown() {
        if (this._ended || this._lostTimer) return;
        this._lostTimer = setTimeout(() => {
            this._lostTimer = null;
            this._lost(`remote node unreachable for ${LINK_LOST_GRACE_MS / 1000}s`);
        }, LINK_LOST_GRACE_MS);
        if (this._lostTimer.unref) this._lostTimer.unref();
    }

    /** The node can no longer carry this session; Player decides how to recover. */
    _lost(reason) {
        if (this._ended) return;
        this._end();
        this.player._rejectPending(reason);
        console.warn(`[RemoteVoice] Session for guild ${this.guildId} on "${this.node.name}" lost: ${reason}`);
        if (typeof this.onLost === 'function') this.onLost(reason);
    }

    move(channelId, selfDeaf = this.selfDeaf) {
        this.channelId = channelId;
        this.selfDeaf = selfDeaf;
        this._joined = false;
        if (this.link.ready) this._linkUp();
    }

    _handle(msg) {
        if (this._ended) return;
        switch (msg.op) {
            case 'sendPayload':
                if (this.adapter) this.adapter.sendPayload(msg.payload);
                break;
            case 'connState':
                if (msg.ping) this.connection.ping = msg.ping;
                if (msg.status === STATUS.Destroyed) {
                    this._lost('remote node closed the voice session');
                } else if (msg.status) {
                    this.connection._setStatus(msg.status);
                }
                break;
            default:
                this.player._handle(msg);
        }
    }

    _leave() {
        if (this._ended) return;
        // The bot owns the gateway, so it leaves the channel itself; the node only closes its side.
        // (Relaying the node's own op 4 back would race this session being torn down.)
        this.link._sendRaw({ op: 'leave', sid: this.sid, silent: true });
        if (this.adapter) {
            this.adapter.sendPayload({
                op: 4,
                d: { guild_id: this.guildId, channel_id: null, self_mute: false, self_deaf: false }
            });
        }
        this._end();
    }

    /** Detaches from the node and the gateway adapter, leaving the channel untouched. */
    detach() {
        if (this._ended) return;
        this.link._sendRaw({ op: 'leave', sid: this.sid, silent: true });
        this._end();
    }

    _end() {
        this._ended = true;
        this._outbox.length = 0;
        if (this._lostTimer) clearTimeout(this._lostTimer);
        this._lostTimer = null;
        this.link.sessions.delete(this.sid);
        if (this.adapter) {
            const adapter = this.adapter;
            this.adapter = null;
            try { adapter.destroy(); } catch {}
        }
    }
}

const links = new Map();

function linkFor(node, userId) {
    let link = links.get(node.id);
    if (link && (link.node.host !== node.host || link.node.port !== node.port)) {
        link.close();
        link = null;
    }
    if (!link) {
        link = new NodeVoiceLink(node, userId);
        links.set(node.id, link);
    }
    link.node = node;
    return link;
}

/**
 * Starts a remote voice session for a guild on an audio node.
 */
function createSession(node, opts) {
    const userId = opts.guild.client?.user?.id;
    return new RemoteVoiceSession(linkFor(node, userId), opts);
}

function closeAll() {
    for (const link of links.values()) link.close();
    links.clear();
}

module.exports = {
    createSession,
    closeAll,
    STATUS,
    RemoteAudioPlayer,
    RemoteVoiceConnection,
    RemoteVoiceSession,
    NodeVoiceLink
};
