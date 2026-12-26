const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const router = require('../src/cluster/NodeRouter');

const saved = new Map(router.nodes);
afterEach(() => {
    router.nodes = new Map(saved);
    delete process.env.VOICE_MODE;
});

function remote(id, extra = {}) {
    return { id, name: id, type: 'remote', host: '10.0.0.1', port: 2333, status: 'online', voice: true, activeRooms: 0, maxRooms: 10, maxFreeRooms: 10, ...extra };
}

function only(...nodes) {
    router.nodes = new Map(nodes.map(n => [n.id, n]));
}

test('voice goes to an online node that can carry it', () => {
    only(remote('a'));
    assert.equal(router.selectVoiceNode('g', true)?.id, 'a');
});

test('a node without remote voice, offline, cooling down or full keeps voice local', () => {
    for (const node of [
        remote('a', { voice: false }),
        remote('a', { status: 'offline' }),
        remote('a', { streamCooldownUntil: Date.now() + 60000 }),
        remote('a', { activeRooms: 10 })
    ]) {
        only(node);
        assert.equal(router.selectVoiceNode('g', true), null, JSON.stringify(node));
    }
});

test('VOICE_MODE=local turns remote voice off', () => {
    only(remote('a'));
    process.env.VOICE_MODE = 'local';
    assert.equal(router.selectVoiceNode('g', true), null);
});
