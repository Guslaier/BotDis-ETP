const {
    joinVoiceChannel,
    createAudioPlayer,
    AudioPlayerStatus,
    VoiceConnectionStatus,
    NoSubscriberBehavior,
    entersState
} = require('@discordjs/voice');
const crypto = require('crypto');
const { createBufferedResource } = require('./helpers/opusResource');
const { adapterFor } = require('./helpers/voiceHandover');
const CacheManager = require('./CacheManager');
const settingsManager = require('./helpers/settingsManager');
const subscriptionManager = require('./billing/subscriptionManager');
const featureManager = require('./helpers/featureManager');
const AutoplayEngine = require('./helpers/autoplayEngine');

// How long voice stays on the bot after a node failure before trying a node again.
const VOICE_RETURN_DELAY_MS = 60000;

class PlayerQueue extends Array {
    static get [Symbol.species]() {
        return Array;
    }

    constructor(player) {
        super();
        this.player = player;
        this.current = null;
        this.previous = null;
    }

    add(track) {
        const wasEmpty = this.length === 0;
        if (Array.isArray(track)) {
            this.push(...track);
        } else {
            this.push(track);
        }
        if (wasEmpty && this.player && this.player.warmUp) this.player.warmUp(this[0]);
        if (this.player && this.player._invalidateAutoplayPreload) {
            this.player._invalidateAutoplayPreload();
        }
        this._triggerPreCache();
    }

    unshift(...items) {
        const result = super.unshift(...items);
        if (this.player && this.player._invalidateAutoplayPreload) {
            this.player._invalidateAutoplayPreload();
        }
        this._triggerPreCache();
        return result;
    }

    shift() {
        const result = super.shift();
        this._triggerPreCache();
        return result;
    }

    _triggerPreCache() {
        if (this.player && this.player._preCacheNextTrack) {
            this.player._preCacheNextTrack();
        }
    }

    clear() {
        this.length = 0;
    }

    shuffle() {
        for (let i = this.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [this[i], this[j]] = [this[j], this[i]];
        }
    }

    remove(index) {
        if (index >= 0 && index < this.length) {
            return this.splice(index, 1)[0];
        }
        return null;
    }

    get totalSize() {
        return this.length + (this.current ? 1 : 0);
    }
}

class Player {
    constructor(manager, options) {
        this.manager = manager;
        this.guildId = options.guildId;
        this.voiceId = options.voiceId;
        this.textId = options.textId;
        this.volume = typeof options.volume === 'number' ? options.volume : settingsManager.getGuildVolume(this.guildId);
        this.loop = 'none'; // 'none' | 'track' | 'queue'
        this.autoplay = typeof options.autoplay === 'boolean' ? options.autoplay : settingsManager.getGuildAutoplay(this.guildId);
        const tier = subscriptionManager.getTierConfig(this.guildId);
        this.audioFilter = tier.audioFilter || 'off';
        this.autoplayEngine = new AutoplayEngine(this);
        this.playedHistory = this.autoplayEngine.playedIds;
        this.recentArtists = this.autoplayEngine.recentArtists;
        this._preloadedAutoplayTrack = null;
        this._preloadedAutoplaySeedTrackId = null;
        this._autoplayPreloadTimer = null;
        this.paused = false;
        this.playing = false;
        this.nowPlayingMessage = null;
        this._position = 0;
        this.playbackStartTime = 0;

        this.queue = new PlayerQueue(this);
        // Voice runs either here (a local VoiceConnection + AudioPlayer) or on an audio node
        // (voiceSession, whose connection/player stand-ins speak the same API).
        this.audioPlayer = null;
        this.voiceSession = null;
        this._selfDeaf = options.deaf !== false;
        this.connection = null;
        this.currentResource = null;
        this.currentProcess = null;
        this._playToken = 0;
        this._advancing = false;
        this._starting = false; // in-flight guard
        this._consecutivePlayErrors = 0;
        this._isSkipping = false;
        this._voiceFellBack = false; // voice left its node; go back once a node can carry it again
        this._voiceReturnAt = 0;
        this._failedTrack = null; // track whose stream failed to start; its "skip" is not listener feedback
        this._destroyed = false;
        this._isStopping = false;
        this.previousTracks = [];
        this._actionDebounceTimer = null;
        this._seekDebounceTimer = null;
        this._pendingSeekPosition = null;
        this._intentionalStop = false;

        this._setupVoiceConnection(options);
        if (!this.audioPlayer) this.audioPlayer = this._createLocalAudioPlayer();
        this._setupAudioPlayer();
        this.enforceTierLimits();
    }

    _createLocalAudioPlayer() {
        return createAudioPlayer({
            behaviors: {
                noSubscriber: NoSubscriberBehavior.Play,
                maxMissedFrames: parseInt(process.env.MAX_MISSED_FRAMES || '350', 10)
            }
        });
    }

    _isAutoplayAllowed() {
        return Boolean(featureManager.checkAccess('autoplay', this.guildId)?.allowed);
    }

    _invalidateAutoplayPreload() {
        this._preloadedAutoplayTrack = null;
        this._preloadedAutoplaySeedTrackId = null;
        if (this._autoplayPreloadTimer) {
            clearTimeout(this._autoplayPreloadTimer);
            this._autoplayPreloadTimer = null;
        }
    }

    setAutoplay(enabled) {
        const next = Boolean(enabled) && this._isAutoplayAllowed();
        this.autoplay = next;
        settingsManager.setGuildAutoplay(this.guildId, next);
        if (!next) {
            this._invalidateAutoplayPreload();
        } else if (this.playing && this.queue.current && this.queue.length === 0 && !this._preloadedAutoplayTrack) {
            this._scheduleAutoplayPreload(this.queue.current);
        }
        return this.autoplay;
    }

    enforceTierLimits() {
        const isSupp = subscriptionManager.isSupporter(this.guildId);
        if (this.autoplay && !this._isAutoplayAllowed()) {
            this.setAutoplay(false);
        }
        if (!isSupp) {
            if (this.audioFilter && this.audioFilter !== 'off') {
                this.audioFilter = 'off';
                subscriptionManager.setGuildAudioFilter(this.guildId, 'off');
                if (this.playing && this.queue.current) {
                    try { this.seek(this.position); } catch {}
                }
            }
            const maxFreeQ = 15;
            if (this.queue && this.queue.length > maxFreeQ) {
                this.queue.splice(maxFreeQ);
            }
        } else {
            const maxSuppQ = 100;
            if (this.queue && this.queue.length > maxSuppQ) {
                this.queue.splice(maxSuppQ);
            }
        }
        return isSupp;
    }

    /**
     * Joins (or moves to) this.voiceId. The first join sends voice to an audio node when one can
     * carry it, so frames are paced on that machine instead of this one; otherwise voice is local.
     */
    _setupVoiceConnection(options = {}) {
        const guild = this.manager.client.guilds.cache.get(this.guildId);
        if (!guild) return;
        if (options.deaf !== undefined) this._selfDeaf = options.deaf !== false;

        if (this.voiceSession) {
            this.voiceSession.move(this.voiceId, this._selfDeaf);
            return;
        }

        if (!this.connection && !options.forceLocal) {
            const nodeRouter = require('./cluster/NodeRouter');
            const voiceNode = nodeRouter.selectVoiceNode(this.guildId, subscriptionManager.isSupporter(this.guildId));
            if (voiceNode) {
                this._setupRemoteVoice(guild, voiceNode);
                return;
            }
        }

        this._setupLocalVoice(guild);
    }

    _setupLocalVoice(guild) {
        if (!this.audioPlayer) this.audioPlayer = this._createLocalAudioPlayer();
        const isNew = !this.connection;
        this.connection = joinVoiceChannel({
            channelId: this.voiceId,
            guildId: this.guildId,
            adapterCreator: adapterFor(guild),
            selfDeaf: this._selfDeaf
        });
        // Moving channels rejoins the same connection; its listeners are already in place.
        if (!isNew) return;
        this.connection.subscribe(this.audioPlayer);
        this._watchConnection(this.connection);
    }

    _setupRemoteVoice(guild, node) {
        const RemoteVoice = require('./cluster/RemoteVoice');
        const session = RemoteVoice.createSession(node, {
            guild,
            channelId: this.voiceId,
            selfDeaf: this._selfDeaf,
            onLost: (reason) => this._onRemoteVoiceLost(session, reason)
        });
        this.voiceSession = session;
        this.node = node;
        this.connection = session.connection;
        this.audioPlayer = session.player;
        console.log(`[Player] Voice for guild ${this.guildId} runs on audio node "${node.name}" (${node.host}:${node.port || 2333})`);
        this._watchConnection(this.connection);
    }

    _watchConnection(connection) {
        connection.on('error', error => console.error(`[VoiceConnection ERROR] guild ${this.guildId}:`, error.message));

        entersState(connection, VoiceConnectionStatus.Ready, 20_000)
            .then(() => console.log(`[Player] Voice connection ready for guild ${this.guildId}${this.voiceSession ? ' (remote)' : ''}`))
            .catch(err => {
                if (this.connection === connection) console.error(`[Player] Voice connection error:`, err.message);
            });

        connection.on(VoiceConnectionStatus.Disconnected, async () => {
            try {
                await Promise.race([
                    entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
                    entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
                ]);
            } catch {
                if (this.connection === connection) this.destroy();
            }
        });
    }

    /**
     * The audio node carrying this guild's voice is gone. Voice moves back to the bot and the
     * current track carries on from where it was, so a node restart costs a moment, not the session.
     */
    _onRemoteVoiceLost(session, reason) {
        if (this._destroyed || this.voiceSession !== session) return;
        const guild = this.manager.client.guilds.cache.get(this.guildId);
        const track = this.queue.current;
        const resumeAt = this.position;
        const wasActive = Boolean(track) && (this.playing || this._starting || this.paused);
        const wasPaused = this.paused;
        console.warn(`[Player] Remote voice lost for guild ${this.guildId} (${reason}); moving voice back to the bot`);

        this._playToken++;
        if (!guild) {
            this._dropVoice();
            this.destroy();
            return;
        }
        this._moveVoiceHome(guild);

        if (wasActive) {
            this.queue.current = track;
            this._executeSeek(resumeAt)
                .then(() => { if (wasPaused && !this._destroyed) this.pause(true); })
                .catch(() => {});
        }
    }

    /** Lets go of the current voice backend without leaving the channel. */
    _dropVoice() {
        const { connection, audioPlayer, voiceSession } = this;
        this.voiceSession = null;
        this.connection = null;
        this.audioPlayer = null;
        this.currentResource = null;
        if (this.currentProcess) {
            try { this.currentProcess.kill(); } catch {}
            this.currentProcess = null;
        }
        this.playing = false;
        this.paused = false;
        this.node = null;

        try { audioPlayer.removeAllListeners(); } catch {}
        try { connection.removeAllListeners(); } catch {}
        if (voiceSession) {
            try { voiceSession.detach(); } catch {}
        } else {
            // Nobody listens to these any more, and an unhandled 'error' event would crash the bot.
            try { audioPlayer.on('error', () => {}); audioPlayer.stop(true); } catch {}
            try { connection.on('error', () => {}); connection.destroy(false); } catch {}
        }
    }

    _moveVoiceHome(guild) {
        this._dropVoice();
        this._voiceFellBack = true;
        this._voiceReturnAt = Date.now() + VOICE_RETURN_DELAY_MS;
        this._setupLocalVoice(guild);
        this._setupAudioPlayer();
    }

    /**
     * Voice that fell back to the bot returns to a node between songs, where nobody hears the switch.
     */
    _returnVoiceToNode() {
        if (!this._voiceFellBack || this.voiceSession || Date.now() < this._voiceReturnAt) return;
        const guild = this.manager.client.guilds.cache.get(this.guildId);
        const nodeRouter = require('./cluster/NodeRouter');
        const node = guild && nodeRouter.selectVoiceNode(this.guildId, subscriptionManager.isSupporter(this.guildId));
        if (!node) return;
        console.log(`[Player] Audio node is back; moving voice for guild ${this.guildId} to it again`);
        this._voiceFellBack = false;
        this._dropVoice();
        this._setupRemoteVoice(guild, node);
        this._setupAudioPlayer();
    }

    /** Waits until audio can be heard. A node that cannot connect hands voice back to the bot. */
    async _waitForVoice() {
        if (this.connection.state.status === VoiceConnectionStatus.Ready) return;
        try {
            await entersState(this.connection, VoiceConnectionStatus.Ready, 15_000);
        } catch (err) {
            const guild = this.manager.client.guilds.cache.get(this.guildId);
            if (!this.voiceSession || this._destroyed || this._isStopping || !guild) throw err;
            console.warn(`[Player] Node voice for guild ${this.guildId} did not connect; moving voice to the bot`);
            this._moveVoiceHome(guild);
            await entersState(this.connection, VoiceConnectionStatus.Ready, 15_000);
        }
    }

    /**
     * Tells the node which song is coming so it can start opening it before play is requested.
     * Only useful when that song is what will be heard next: the room is idle, or about to skip to it.
     */
    warmUp(track, playNow = false) {
        if (!track || !track.uri || !this.voiceSession || this._destroyed || this._isStopping) return;
        if (!playNow && (this.playing || this.paused || this._starting || this._advancing)) return;
        this.voiceSession.warm({ track, filter: this.audioFilter || 'off', bitrate: this.getBitrate() });
    }

    /** Pauses as soon as the audio that is still loading starts. */
    async pauseWhenPlaying() {
        try {
            await entersState(this.audioPlayer, AudioPlayerStatus.Playing, 20_000);
        } catch {
            return false;
        }
        return this.pause(true);
    }

    _setupAudioPlayer() {
        this.audioPlayer.on('stateChange', (oldState, newState) => {
            if (this._destroyed || this._isStopping) return;
            if (newState.status === AudioPlayerStatus.Playing) {
                this.playing = true;
                this.paused = false;
                this._consecutivePlayErrors = 0;
                this.playbackStartTime = Date.now();
                this._intentionalStop = false;
                console.log(`[Player] Audio playback started for: "${this.queue.current?.title}"`);
            } else if (newState.status === AudioPlayerStatus.Idle) {
                this.playing = false;
            }
        });

        this.audioPlayer.on(AudioPlayerStatus.Idle, async () => {
            if (this._destroyed || this._isStopping) return;
            if (this._intentionalStop) {
                this._intentionalStop = false;
                return;
            }
            if (this._starting) return;
            if (this._advancing) return;
            if (this._actionDebounceTimer) return;
            await this._advanceQueue();
        });

        this.audioPlayer.on('error', (error) => {
            if (this._destroyed || this._isStopping || this._starting || this._advancing) return;
            const msg = (error && error.message) ? error.message.toLowerCase() : '';
            if (msg.includes('aborted') || msg.includes('premature close') || msg.includes('destroyed')) {
                return;
            }
            console.error(`AudioPlayer error in guild ${this.guildId}:`, error.message);
            this.manager.emit('playerException', this, this.queue.current, error);
            this.skip({ failed: true });
        });
    }

    async _advanceQueue() {
        if (this._destroyed || this._isStopping || this._advancing) return;
        if (!this.connection) return;
        this._advancing = true;
        try {
            if (this._destroyed || this._isStopping || !this.connection) return;
            try { this.audioPlayer.stop(true); } catch {}
            if (this.currentProcess) {
                try { this.currentProcess.kill(); } catch {}
                this.currentProcess = null;
            }

            const isSkip = this._isSkipping;
            this._isSkipping = false;

            const finishedTrack = this.queue.current;
            const playedMs = this.position;
            this.playing = false;
            this._position = 0;

            if (finishedTrack) {
                // A stream that never started is advanced past like a skip, but it says nothing about taste.
                const streamFailed = this._failedTrack === finishedTrack;
                this._failedTrack = null;
                if (streamFailed) {
                    this.autoplayEngine.recordTrackFailure(finishedTrack);
                } else {
                    this.autoplayEngine.recordTrackOutcome(finishedTrack, playedMs, isSkip);
                }
                this.queue.previous = finishedTrack;
                this.previousTracks.push(finishedTrack);
                if (this.previousTracks.length > 25) this.previousTracks.shift();
                this.manager.emit('playerEnd', this, finishedTrack);

                if (this._destroyed || this._isStopping || !this.connection) return;

                if (this.loop === 'track' && !isSkip) {
                    await this.playTrack(finishedTrack);
                    return;
                } else if (this.loop === 'queue' && !isSkip) {
                    this.queue.add(finishedTrack);
                }
            }

            if (this._destroyed || this._isStopping || !this.connection) return;

            this.enforceTierLimits();
            const isSupp = subscriptionManager.isSupporter(this.guildId);

            const referenceTrack = finishedTrack || this.queue.previous;
            if (this.queue.length > 0) {
                let nextTrack = this.queue.shift();
                while (nextTrack && !isSupp && (nextTrack.duration > 600 || nextTrack.isStream)) {
                    console.log(`[Player] Skipping over-10min track "${nextTrack.title}" for Free tier.`);
                    nextTrack = this.queue.shift();
                }
                if (nextTrack) {
                    await this.playTrack(nextTrack);
                } else {
                    this.queue.current = null;
                    this.manager.emit('playerEmpty', this);
                }
            } else if (this.autoplay && this._isAutoplayAllowed() && (this._preloadedAutoplayTrack || referenceTrack)) {
                let nextTrack = this._preloadedAutoplayTrack;
                this._preloadedAutoplayTrack = null;

                if (!nextTrack && referenceTrack) {
                    nextTrack = await this._findNextAutoplayTrack(referenceTrack);
                }

                if (this._destroyed || this._isStopping || !this.connection) return;

                if (nextTrack) {
                    console.log(`[Player] Autoplay playing next: "${nextTrack.title}" (${nextTrack.uri})`);
                    await this.playTrack(nextTrack);
                } else {
                    this.queue.current = null;
                    this.manager.emit('playerEmpty', this);
                }
            } else {
                this.queue.current = null;
                this.manager.emit('playerEmpty', this);
            }
        } catch (error) {
            console.error('[Player] Advance error:', error);
            this.manager.emit('playerException', this, this.queue.current, error);
        } finally {
            this._advancing = false;
        }
    }

    get position() {
        if (!this.playing || this.paused) return this._position || 0;
        return (this._position || 0) + (Date.now() - this.playbackStartTime);
    }

    set position(val) {
        this._position = val;
    }

    async play() {
        if (this._destroyed || this._isStopping || !this.connection || this.playing || this._starting || this._advancing) return;
        await this._advanceQueue();
    }

    _createBufferedResource(stream) {
        return createBufferedResource(stream, this.volume ?? 100, this.getBitrate());
    }

    /**
     * Starts the track's audio at seekSeconds on whichever voice backend this player uses.
     * Returns false when a newer play/skip/stop took over while the stream was being opened.
     */
    async _startAudio(track, seekSeconds, token) {
        if (this.voiceSession) {
            const player = this.audioPlayer;
            this.currentProcess = null;
            this.currentResource = { volume: { setVolume: (v) => player.setVolume(Math.round(v * 100)) } };
            const result = await player.playRemote({
                track,
                seek: seekSeconds,
                filter: this.audioFilter || 'off',
                bitrate: this.getBitrate(),
                volume: this.volume ?? 100
            });
            if (result && result.realSource) track.realSource = result.realSource;
            if (result && result.fallbackUri) track.fallbackUri = result.fallbackUri;
            return !this._destroyed && !this._isStopping && token === this._playToken && Boolean(this.connection);
        }

        const stream = await CacheManager.createTrackStream(
            track,
            seekSeconds,
            100,
            (proc) => {
                if (this._destroyed || this._isStopping || token !== this._playToken || !this.connection) {
                    try { proc.kill(); } catch {}
                    return;
                }
                this.currentProcess = proc;
            },
            {
                audioFilter: this.audioFilter || 'off',
                bitrate: this.getBitrate(),
                node: this.node,
                player: this
            }
        );

        if (this._destroyed || this._isStopping || token !== this._playToken || !this.connection) {
            if (stream && stream.kill) {
                try { stream.kill(); } catch {}
            }
            return false;
        }

        const buffered = this._createBufferedResource(stream);
        this.currentProcess = buffered.stream;
        this.currentResource = buffered.resource;
        this.audioPlayer.play(buffered.resource);
        return true;
    }

    async playTrack(track, startAtMs = 0) {
        if (this._destroyed || this._isStopping || !this.connection) return;
        const token = ++this._playToken;
        this._starting = true;
        let shouldAdvanceAfterError = false;
        try {
            this.queue.current = track;
            this._position = startAtMs;
            this.playbackStartTime = Date.now();
            this.manager.emit('playerPrepare', this, track);
            this._failedTrack = null;
            if (track) {
                this.autoplayEngine.recordTrackPlay(track);
                // A manual track changes the session; a preloaded pick equal to this very track would repeat it.
                const preloaded = this._preloadedAutoplayTrack;
                const preloadedIsThisTrack = preloaded && (preloaded === track
                    || (preloaded.identifier && preloaded.identifier === track.identifier));
                if (!track.isAutoplay || preloadedIsThisTrack) {
                    this._invalidateAutoplayPreload();
                }
            }

            if (!this.connection) return;

            this._returnVoiceToNode();
            if (this.connection.state.status !== VoiceConnectionStatus.Ready) {
                await this._waitForVoice();
                if (this._destroyed || this._isStopping || token !== this._playToken || !this.connection) return;
            }

            const streamPrepStart = Date.now();
            console.log(`[Player] Preparing stream: "${track.title}" (Guild: ${this.guildId})`);

            this._intentionalStop = true;
            try { this.audioPlayer.stop(true); } catch {}
            if (this.currentProcess) {
                try { this.currentProcess.kill(); } catch {}
                this.currentProcess = null;
            }

            if (this._destroyed || this._isStopping || token !== this._playToken || !this.connection) return;

            // Remote voice streams on its own node; local voice picks a stream source per track.
            if (!this.voiceSession) {
                const nodeRouter = require('./cluster/NodeRouter');
                const isSupporter = subscriptionManager.isSupporter(this.guildId);
                if (!this.node || this.node.status !== 'online' || this.node.type === 'local' || (nodeRouter.isNodeStreamHealthy && !nodeRouter.isNodeStreamHealthy(this.node))) {
                    const bestNode = nodeRouter.selectBestNode(this.guildId, isSupporter);
                    if (bestNode) this.node = bestNode;
                }
            }

            if (!(await this._startAudio(track, Math.floor(startAtMs / 1000), token))) return;
            console.log(`[Player] Audio resource dispatched to voice channel in ${Date.now() - streamPrepStart}ms: "${track.title}"`);
            this.manager.emit('playerStart', this, track);
            this._preCacheNextTrack();
            this._scheduleAutoplayPreload(track);
        } catch (error) {
            if (this._destroyed || token !== this._playToken) return;
            console.error(`Failed to play track ${track.title}:`, error.message);
            this.manager.emit('playerException', this, track, error);
            this._failedTrack = track;
            this.playing = false;
            if (this.audioPlayer.state.status !== AudioPlayerStatus.Idle) {
                this._intentionalStop = true;
                try { this.audioPlayer.stop(true); } catch {}
            } else {
                this._intentionalStop = false;
            }
            if (!this._isStopping && this.connection) {
                shouldAdvanceAfterError = true;
            }
        } finally {
            this._starting = false;
            if (shouldAdvanceAfterError && !this._destroyed && !this._isStopping && this.connection && token === this._playToken) {
                this._consecutivePlayErrors++;
                if (this._consecutivePlayErrors <= 3) {
                    console.warn(`[Player] Recovering from stream error (${this._consecutivePlayErrors}/3), advancing to next track...`);
                    setTimeout(() => {
                        if (!this._destroyed && !this._isStopping && this.connection && !this._advancing && !this._starting) {
                            this._intentionalStop = false;
                            this._isSkipping = true;
                            this._advanceQueue().catch(() => {});
                        }
                    }, 500).unref();
                } else {
                    console.error('[Player] 3 consecutive playback failures. Stopping queue to prevent loop.');
                    this.queue.current = null;
                    this.manager.emit('playerEmpty', this);
                }
            }
        }
    }

    pause(pause = true) {
        if (pause) {
            this.audioPlayer.pause();
            this._position = this.position;
            this.paused = true;
        } else {
            this.audioPlayer.unpause();
            this.playbackStartTime = Date.now();
            this.paused = false;
        }
        return this.paused;
    }

    resume() {
        return this.pause(false);
    }

    /**
     * @param {{ failed?: boolean }} [options] failed: playback broke on its own, nobody asked to skip.
     */
    skip(options) {
        if (this._destroyed || !this.connection) return false;

        const skippedTrack = this.queue.current;
        const playedMs = this.position;
        const playbackFailed = Boolean(options && options.failed) || (Boolean(skippedTrack) && this._failedTrack === skippedTrack);
        this._failedTrack = null;

        // Stop current playing stream immediately to silence audio
        this._intentionalStop = true;
        this._playToken++;
        this._advancing = false;
        if (this.currentProcess) {
            try { this.currentProcess.kill(); } catch {}
            this.currentProcess = null;
        }
        try { this.audioPlayer.stop(true); } catch {}
        this.playing = false;

        // Archive current track into previousTracks stack and record skip feedback
        if (skippedTrack) {
            // Only a listener's skip is feedback. A track that broke early was never really heard;
            // one that broke late was listened to for as long as it lasted.
            let outcome = { isEarlySkip: false };
            if (playbackFailed && playedMs < 30000) {
                this.autoplayEngine.recordTrackFailure(skippedTrack);
            } else {
                outcome = this.autoplayEngine.recordTrackOutcome(skippedTrack, playedMs, !playbackFailed);
            }
            const skippedArtist = this._extractArtistName(skippedTrack);
            const preloadedArtist = this._preloadedAutoplayTrack ? this._extractArtistName(this._preloadedAutoplayTrack) : '';
            const seededFromSkipped = this._preloadedAutoplaySeedTrackId && skippedTrack.identifier === this._preloadedAutoplaySeedTrackId;
            if (outcome.isEarlySkip || seededFromSkipped || (skippedArtist && preloadedArtist && skippedArtist === preloadedArtist)) {
                this._invalidateAutoplayPreload();
            }
            this.previousTracks.push(skippedTrack);
            if (this.previousTracks.length > 30) this.previousTracks.shift();
            this.queue.previous = skippedTrack;
        }

        // Shift next track in memory immediately
        const isSupp = subscriptionManager.isSupporter(this.guildId);
        let nextTrack = null;
        while (this.queue.length > 0) {
            const candidate = this.queue.shift();
            if (!isSupp && (candidate.duration > 600 || candidate.isStream)) {
                console.log(`[Player] Skipping over-10min track "${candidate.title}" for Free tier.`);
                continue;
            }
            nextTrack = candidate;
            break;
        }

        if (!nextTrack && this.autoplay && this._isAutoplayAllowed() && this._preloadedAutoplayTrack) {
            nextTrack = this._preloadedAutoplayTrack;
            this._preloadedAutoplayTrack = null;
        }

        this.queue.current = nextTrack;

        // Debounce actual playback start across 250ms to handle rapid clicking/spamming
        if (this._actionDebounceTimer) {
            clearTimeout(this._actionDebounceTimer);
        }

        return new Promise((resolve) => {
            this._actionDebounceTimer = setTimeout(async () => {
                this._actionDebounceTimer = null;
                if (this._destroyed || this._isStopping || !this.connection) {
                    return resolve(false);
                }

                if (this.queue.current) {
                    await this.playTrack(this.queue.current);
                    resolve(true);
                } else if (this.autoplay && this._isAutoplayAllowed()) {
                    const refTrack = this.queue.previous;
                    let autoTrack = this._preloadedAutoplayTrack;
                    this._preloadedAutoplayTrack = null;
                    if (!autoTrack && refTrack) {
                        this._starting = true;
                        this.manager.emit('playerPrepare', this, refTrack);
                        autoTrack = await this._findNextAutoplayTrack(refTrack);
                        this._starting = false;
                    }
                    if (autoTrack && !this._destroyed && !this._isStopping) {
                        console.log(`[Player] Autoplay playing next: "${autoTrack.title}" (${autoTrack.uri})`);
                        await this.playTrack(autoTrack);
                        resolve(true);
                    } else {
                        this.queue.current = null;
                        this.manager.emit('playerEmpty', this);
                        resolve(false);
                    }
                } else {
                    this.queue.current = null;
                    this.manager.emit('playerEmpty', this);
                    resolve(false);
                }
            }, 250);
        });
    }

    stop() {
        if (this._destroyed) return;
        this._intentionalStop = true;
        this._isStopping = true;
        if (this._actionDebounceTimer) {
            clearTimeout(this._actionDebounceTimer);
            this._actionDebounceTimer = null;
        }
        if (this._seekDebounceTimer) {
            clearTimeout(this._seekDebounceTimer);
            this._seekDebounceTimer = null;
        }
        this._pendingSeekPosition = null;

        if (this._preCacheTimer) {
            clearTimeout(this._preCacheTimer);
            this._preCacheTimer = null;
        }
        this._invalidateAutoplayPreload();
        this.autoplayEngine.reset();
        this._isSkipping = false;
        this._playToken++;
        this.playing = false;
        this.paused = false;
        if (this.currentProcess) {
            try { this.currentProcess.kill(); } catch {}
            this.currentProcess = null;
        }
        this.queue.clear();
        this.queue.current = null;
        try {
            this.audioPlayer.stop(true);
        } catch {}
        setTimeout(() => {
            if (!this._destroyed) {
                this._isStopping = false;
            }
        }, 500);
    }

    getBitrate() {
        const tier = subscriptionManager.getTierConfig(this.guildId);
        return tier.bitrate || '128k';
    }

    setFilter(filter) {
        if (!subscriptionManager.isSupporter(this.guildId)) {
            this.audioFilter = 'off';
            subscriptionManager.setGuildAudioFilter(this.guildId, 'off');
            return 'off';
        }
        this.audioFilter = filter || 'off';
        subscriptionManager.setGuildAudioFilter(this.guildId, this.audioFilter);
        if (this.playing && this.queue.current) {
            this.seek(this.position);
        }
        return this.audioFilter;
    }

    setVolume(volume) {
        this.volume = volume;
        settingsManager.setGuildVolume(this.guildId, volume);
        if (this.currentResource && this.currentResource.volume) {
            this.currentResource.volume.setVolume(Math.max(0, volume / 100));
            return;
        }
        if (this.playing && this.queue.current) {
            this.seek(this.position);
        }
    }

    setLoop(mode) {
        this.loop = mode;
        return this.loop;
    }

    cycleLoop() {
        if (this.loop === 'none') this.loop = 'track';
        else if (this.loop === 'track') this.loop = 'queue';
        else this.loop = 'none';
        return this.loop;
    }

    playPrevious() {
        if (this._destroyed || !this.connection) return false;

        const hasHistory = this.previousTracks && this.previousTracks.length > 0;
        const fallbackPrev = this.queue.previous;
        if (!hasHistory && !fallbackPrev) return false;

        // Stop current playing stream immediately to silence audio
        this._intentionalStop = true;
        this._playToken++;
        this._advancing = false;
        if (this.currentProcess) {
            try { this.currentProcess.kill(); } catch {}
            this.currentProcess = null;
        }
        try { this.audioPlayer.stop(true); } catch {}
        this.playing = false;

        // Push current track back to the front of queue so user can skip forward again
        if (this.queue.current) {
            this.queue.unshift(this.queue.current);
        }

        // Pop the previous track from history stack
        const prevTrack = hasHistory ? this.previousTracks.pop() : fallbackPrev;
        this.queue.current = prevTrack;
        this.queue.previous = this.previousTracks.length > 0 ? this.previousTracks[this.previousTracks.length - 1] : null;

        // Debounce actual playback start across 250ms to handle rapid clicking/spamming
        if (this._actionDebounceTimer) {
            clearTimeout(this._actionDebounceTimer);
        }

        return new Promise((resolve) => {
            this._actionDebounceTimer = setTimeout(async () => {
                this._actionDebounceTimer = null;
                if (this._destroyed || this._isStopping || !this.connection) {
                    return resolve(false);
                }

                if (this.queue.current) {
                    await this.playTrack(this.queue.current);
                    resolve(true);
                } else {
                    resolve(false);
                }
            }, 250);
        });
    }

    _scheduleAutoplayPreload(currentTrack) {
        if (this._autoplayPreloadTimer) {
            clearTimeout(this._autoplayPreloadTimer);
            this._autoplayPreloadTimer = null;
        }

        if (this._destroyed || this._isStopping || !this.connection || !this.autoplay || !this._isAutoplayAllowed() || this.queue.length > 0) return;

        // Pre-fetch next autoplay song in background 3 seconds after playback starts
        this._autoplayPreloadTimer = setTimeout(async () => {
            this._autoplayPreloadTimer = null;
            if (this._destroyed || this._isStopping || !this.connection || !this.autoplay || !this._isAutoplayAllowed() || this.queue.length > 0 || this._preloadedAutoplayTrack) return;
            if (this.queue.current !== currentTrack) return;
            try {
                console.log(`[Player:Autoplay] Pre-fetching next song in background for: "${currentTrack.title}"`);
                const track = await this._findNextAutoplayTrack(currentTrack);
                if (this._destroyed || this._isStopping || !this.connection) return;
                // The search can outlive its track. Once playback has moved on (or is moving on and
                // choosing for itself), this pick is stale and could even be the song now playing.
                if (this.queue.current !== currentTrack || this._advancing || this._preloadedAutoplayTrack) return;
                if (track && this.autoplay && this.queue.length === 0) {
                    this._preloadedAutoplayTrack = track;
                    this._preloadedAutoplaySeedTrackId = currentTrack?.identifier || null;
                    console.log(`[Player:Autoplay] Pre-cached candidate ready: "${track.title}" (${track.uri})`);
                    const streamMode = (process.env.STREAM_MODE || 'auto').toLowerCase().trim();
                    if (streamMode !== 'pipe') {
                        this._triggerNodePrecache(track);
                    }
                }
            } catch (err) {
                console.warn('[Player:Autoplay] Preload failed:', err.message);
            }
        }, 3000);
    }

    _extractArtistName(track) {
        return this.autoplayEngine.extractArtistName(track);
    }

    async _findNextAutoplayTrack(lastTrack) {
        return await this.autoplayEngine.findNextTrack(lastTrack);
    }

    seekBy(deltaMs) {
        if (!this.queue.current || this._destroyed || this._isStopping) return;
        const currentBase = this._pendingSeekPosition !== null ? this._pendingSeekPosition : this.position;
        const maxDuration = this.queue.current.length || (this.queue.current.duration ? this.queue.current.duration * 1000 : Infinity);
        const targetPos = Math.max(0, Math.min(currentBase + deltaMs, maxDuration > 0 && maxDuration !== Infinity ? maxDuration - 1000 : Infinity));
        return this.seek(targetPos);
    }

    seek(positionMs) {
        if (!this.queue.current || this._destroyed || this._isStopping) return;
        this._pendingSeekPosition = Math.max(0, positionMs);
        this.position = this._pendingSeekPosition;

        if (this._seekDebounceTimer) {
            clearTimeout(this._seekDebounceTimer);
        }

        return new Promise((resolve) => {
            this._seekDebounceTimer = setTimeout(async () => {
                this._seekDebounceTimer = null;
                const finalPos = this._pendingSeekPosition;
                this._pendingSeekPosition = null;
                try {
                    await this._executeSeek(finalPos !== null ? finalPos : positionMs);
                } catch (err) {
                    console.error('[Player] Seek error:', err.message);
                }
                resolve();
            }, 300);
        });
    }

    async _executeSeek(positionMs) {
        if (!this.queue.current || this._destroyed || this._isStopping) return;
        const token = ++this._playToken;
        this._starting = true;
        this._intentionalStop = true;
        try {
            try { this.audioPlayer.stop(true); } catch {}
            if (this.currentProcess) {
                try { this.currentProcess.kill(); } catch {}
                this.currentProcess = null;
            }

            const seekSeconds = Math.max(0, Math.floor(positionMs / 1000));
            this.position = positionMs;
            this.playbackStartTime = Date.now();
            if (!(await this._startAudio(this.queue.current, seekSeconds, token))) return;
            this.position = positionMs;
            this.playbackStartTime = Date.now();
        } catch (error) {
            if (token === this._playToken) console.error('[Player] Seek error:', error.message);
        } finally {
            this._starting = false;
        }
    }

    _preCacheNextTrack() {
        if (this._destroyed || this._isStopping || !this.connection) return;
        const streamMode = (process.env.STREAM_MODE || 'auto').toLowerCase().trim();
        if (streamMode === 'pipe') return;

        if (this._preCacheTimer) {
            clearTimeout(this._preCacheTimer);
            this._preCacheTimer = null;
        }

        // Delay pre-caching by 8s so current track playback stabilizes first
        this._preCacheTimer = setTimeout(() => {
            if (this._destroyed || this._isStopping || !this.connection) return;
            // Pre-cache only if RAM usage is healthy (<150MB) and player is still active
            const mem = process.memoryUsage();
            if (mem.rss > 150 * 1024 * 1024) return;

            if (this.queue.length > 0 && this.playing) {
                const nextTrack = this.queue[0];
                this._triggerNodePrecache(nextTrack);
            }
        }, 8000);
    }

    _triggerNodePrecache(track) {
        if (!track || !track.uri) return;
        const identifier = track.identifier || crypto.createHash('md5').update(track.uri || '').digest('hex').slice(0, 20);
        const nodeRouter = require('./cluster/NodeRouter');
        if (this.node && this.node.type === 'remote' && this.node.status === 'online' && (!nodeRouter.isNodeStreamHealthy || nodeRouter.isNodeStreamHealthy(this.node))) {
            const http = require('http');
            const q = new URLSearchParams({
                uri: track.uri,
                identifier: identifier,
                title: track.title || ''
            });
            const req = http.request({
                hostname: this.node.host,
                port: this.node.port || 2333,
                path: `/api/node/precache?${q.toString()}`,
                method: 'POST',
                agent: CacheManager._httpAgent || undefined,
                timeout: 5000,
                headers: {
                    'x-node-secret': process.env.NODE_AUTH_SECRET || ''
                }
            }, (res) => res.resume());
            req.on('timeout', () => req.destroy());
            req.on('error', () => {});
            req.end();
        } else if (!CacheManager.isCached(identifier)) {
            CacheManager.prepareTrack(track, true).then((res) => {
                // If pre-fetch was preempted/aborted and this room is still playing, retry after 8 seconds
                if (res === null && !this._destroyed && !this._isStopping && this.playing) {
                    setTimeout(() => {
                        if (!this._destroyed && !this._isStopping && this.playing && !CacheManager.isCached(identifier)) {
                            console.log(`[Player:Autoplay] Rescheduling preempted pre-cache for: "${track.title}"`);
                            CacheManager.prepareTrack(track, true).catch(() => {});
                        }
                    }, 8000).unref();
                }
            }).catch(() => {});
        }
    }

    destroy() {
        if (this._destroyed) return;
        this._destroyed = true;
        this._isStopping = true;
        this.playing = false;
        this.paused = false;
        this._playToken++;

        if (this._actionDebounceTimer) {
            clearTimeout(this._actionDebounceTimer);
            this._actionDebounceTimer = null;
        }
        if (this._seekDebounceTimer) {
            clearTimeout(this._seekDebounceTimer);
            this._seekDebounceTimer = null;
        }
        this._pendingSeekPosition = null;

        if (this._preCacheTimer) {
            clearTimeout(this._preCacheTimer);
            this._preCacheTimer = null;
        }
        this._invalidateAutoplayPreload();
        this.autoplayEngine.clear();
        this._isSkipping = false;

        this.queue.clear();
        this.queue.current = null;
        this.queue.previous = null;

        if (this.currentProcess) {
            try { this.currentProcess.kill(); } catch {}
            this.currentProcess = null;
        }

        if (this.audioPlayer) {
            try {
                this.audioPlayer.removeAllListeners();
                this.audioPlayer.stop(true);
            } catch {}
        }

        if (this.nowPlayingMessage) {
            try { this.nowPlayingMessage.delete().catch(() => {}); } catch {}
            this.nowPlayingMessage = null;
        }

        if (this.connection) {
            try {
                this.connection.removeAllListeners();
                this.connection.destroy();
            } catch {}
            this.connection = null;
        }
        this.voiceSession = null;

        if (this.manager && this.manager.players) {
            this.manager.players.delete(this.guildId);
        }

        if (typeof CacheManager.maybeRunGc === 'function') {
            CacheManager.maybeRunGc();
        }
    }
}

module.exports = Player;
