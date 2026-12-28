const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('stream');
const OpusScript = require('opusscript');
const { createBufferedResource, parseBitrate } = require('../src/helpers/opusResource');
const Player = require('../src/Player');

const FRAME = 960;
const SECONDS = 6;

function oggPage(packet, seq) {
    const segments = [...Array(Math.floor(packet.length / 255)).fill(255), packet.length % 255];
    const head = Buffer.alloc(27);
    head.write('OggS', 0);
    head.writeUInt32LE(1, 14);
    head.writeUInt32LE(seq, 18);
    head.writeUInt8(segments.length, 26);
    return Buffer.concat([head, Buffer.from(segments), packet]);
}

/** A few seconds of busy stereo sound, encoded well above every plan's bitrate. */
function song() {
    const encoder = new OpusScript(48000, 2, OpusScript.Application.AUDIO);
    encoder.encoderCTL(4002 /* OPUS_SET_BITRATE */, 128000);
    const opusHead = Buffer.concat([Buffer.from('OpusHead'), Buffer.from([1, 2, 0, 0, 0x80, 0xbb, 0, 0, 0, 0, 0])]);
    const pages = [oggPage(opusHead, 0), oggPage(Buffer.concat([Buffer.from('OpusTags'), Buffer.alloc(8)]), 1)];
    let noise = 1;
    for (let f = 0; f < SECONDS * 50; f++) {
        const pcm = Buffer.alloc(FRAME * 4);
        for (let i = 0; i < FRAME; i++) {
            const t = (f * FRAME + i) / 48000;
            noise = (noise * 16807) % 2147483647;
            const tone = Math.sin(t * 2764) + Math.sin(t * 4147 + Math.sin(t * 30)) + Math.sin(t * 9000);
            pcm.writeInt16LE(Math.round(tone * 5000 + (noise / 2147483647 - 0.5) * 6000), i * 4);
            pcm.writeInt16LE(Math.round(tone * 4000 - (noise / 2147483647 - 0.5) * 6000), i * 4 + 2);
        }
        pages.push(oggPage(encoder.encode(pcm, FRAME), f + 2));
    }
    encoder.delete();
    return pages;
}

/** Bitrate of the packets the voice connection would really be given. */
async function sentKbps(pages, bitrate) {
    const { resource } = createBufferedResource(Readable.from(pages, { objectMode: false }), 100, bitrate);
    let bytes = 0, frames = 0;
    for await (const packet of resource.playStream) {
        bytes += packet.length;
        frames++;
    }
    assert.equal(frames, SECONDS * 50, 'every frame is sent');
    return bytes * 8 / (frames * 0.02) / 1000;
}

test('the sound sent to Discord has the bitrate of the plan', async () => {
    const pages = song();
    const [free, supporter] = await Promise.all([sentKbps(pages, '64k'), sentKbps(pages, '96k')]);
    assert.ok(Math.abs(free - 64) < 64 * 0.12, `free plan sent ${free.toFixed(0)} kbps`);
    assert.ok(Math.abs(supporter - 96) < 96 * 0.12, `Supporter sent ${supporter.toFixed(0)} kbps`);
});

test('a missing or odd bitrate never breaks playback', async () => {
    assert.equal(parseBitrate('64k'), 64000);
    assert.equal(parseBitrate('96K'), 96000);
    for (const odd of [null, undefined, '', 'auto', '-64k', 'k', '64kbps']) assert.equal(parseBitrate(odd), null);
    const pages = song();
    assert.ok(await sentKbps(pages, undefined) > 0);
    assert.ok(await sentKbps(pages, 'auto') > 0);
});

test('local playback uses the plan bitrate too', async () => {
    const pages = song();
    const local = { volume: 100, getBitrate: () => '64k' };
    const { resource } = Player.prototype._createBufferedResource.call(local, Readable.from(pages, { objectMode: false }));
    let bytes = 0;
    for await (const packet of resource.playStream) bytes += packet.length;
    const kbps = bytes * 8 / SECONDS / 1000;
    assert.ok(Math.abs(kbps - 64) < 64 * 0.12, `sent ${kbps.toFixed(0)} kbps`);
});
