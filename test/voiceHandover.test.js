const { test } = require('node:test');
const assert = require('node:assert/strict');
const { adapterFor } = require('../src/helpers/voiceHandover');

let n = 0;
function fakeGuild() {
    const guild = { id: `handover-${++n}`, sent: [] };
    guild.voiceAdapterCreator = (methods) => {
        guild.gateway = methods;
        return { sendPayload: (p) => { guild.sent.push(p); return true; }, destroy() {} };
    };
    return guild;
}
function connect(guild) {
    const got = [];
    const adapter = adapterFor(guild, { replayDelayMs: 20 })({
        onVoiceServerUpdate: (d) => got.push(['server', d.token]),
        onVoiceStateUpdate: (d) => got.push(['state', d.session_id]),
        destroy() {}
    });
    return { adapter, got };
}
const op4 = (channel) => ({ op: 4, d: { channel_id: channel } });
const wait = () => new Promise(r => setTimeout(r, 50));

test('a new connection gets the known credentials when Discord sends none', async () => {
    const guild = fakeGuild();
    connect(guild).adapter.sendPayload(op4('c1'));
    guild.gateway.onVoiceStateUpdate({ channel_id: 'c1', session_id: 's' });
    guild.gateway.onVoiceServerUpdate({ token: 't' });

    const second = connect(guild);
    second.adapter.sendPayload(op4('c1'));
    await wait();
    assert.deepEqual(second.got, [['state', 's'], ['server', 't']]);
});

test('fresh credentials from Discord win over the known ones', async () => {
    const guild = fakeGuild();
    connect(guild);
    guild.gateway.onVoiceStateUpdate({ channel_id: 'c1', session_id: 's' });
    guild.gateway.onVoiceServerUpdate({ token: 't' });
    const second = connect(guild);
    second.adapter.sendPayload(op4('c1'));
    guild.gateway.onVoiceServerUpdate({ token: 'fresh' });
    await wait();
    assert.deepEqual(second.got, [['server', 'fresh']]);
});

test('nothing is replayed after leaving, being kicked, or for another channel', async () => {
    for (const end of [
        (guild, conn) => conn.adapter.sendPayload(op4(null)),
        (guild) => guild.gateway.onVoiceStateUpdate({ channel_id: null }),
        (guild) => guild.gateway.onVoiceStateUpdate({ channel_id: 'elsewhere', session_id: 's' })
    ]) {
        const guild = fakeGuild();
        const first = connect(guild);
        guild.gateway.onVoiceStateUpdate({ channel_id: 'c1', session_id: 's' });
        guild.gateway.onVoiceServerUpdate({ token: 't' });
        end(guild, first);
        const second = connect(guild);
        second.adapter.sendPayload(op4('c1'));
        await wait();
        assert.deepEqual(second.got, []);
    }
});
