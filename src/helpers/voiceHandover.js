/**
 * Gateway voice adapters that survive moving a guild's voice between the bot and an audio node.
 *
 * Asking Discord to join the channel the bot is already in may not produce a new
 * VOICE_SERVER_UPDATE, and without one the new connection would never leave "signalling".
 * The last credentials for each guild are kept here and replayed when Discord stays silent.
 */
const REPLAY_DELAY_MS = 1500;
const credentials = new Map(); // guildId -> { state, server }

function adapterFor(guild, { replayDelayMs = REPLAY_DELAY_MS } = {}) {
    return (methods) => {
        let gotServer = false;
        let timer = null;

        const known = () => {
            let entry = credentials.get(guild.id);
            if (!entry) credentials.set(guild.id, entry = { state: null, server: null });
            return entry;
        };

        const adapter = guild.voiceAdapterCreator({
            onVoiceServerUpdate: (data) => {
                gotServer = true;
                known().server = data;
                methods.onVoiceServerUpdate(data);
            },
            onVoiceStateUpdate: (data) => {
                if (data && data.channel_id) known().state = data;
                else credentials.delete(guild.id);
                methods.onVoiceStateUpdate(data);
            },
            destroy: () => methods.destroy()
        });

        return {
            sendPayload: (payload) => {
                const target = payload && payload.op === 4 ? payload.d && payload.d.channel_id : undefined;
                if (target === null) credentials.delete(guild.id);
                const sent = adapter.sendPayload(payload);
                const last = credentials.get(guild.id);
                if (target && last && last.server && last.state && last.state.channel_id === target) {
                    clearTimeout(timer);
                    gotServer = false;
                    timer = setTimeout(() => {
                        if (gotServer || credentials.get(guild.id) !== last) return;
                        methods.onVoiceStateUpdate(last.state);
                        methods.onVoiceServerUpdate(last.server);
                    }, replayDelayMs);
                    if (timer.unref) timer.unref();
                }
                return sent;
            },
            destroy: () => {
                clearTimeout(timer);
                adapter.destroy();
            }
        };
    };
}

module.exports = { adapterFor };
