const { createAudioResource, StreamType } = require('@discordjs/voice');
const prism = require('prism-media');

/**
 * Wraps an Ogg/WebM Opus byte stream in an audio resource with a deep frame buffer.
 * The demuxer buffers up to 250 Opus frames (~5s) so short source hiccups never reach the listener;
 * the @discordjs/voice default of 16 frames is far too shallow for piped YouTube audio.
 * Used by the bot (local voice) and by audio nodes (remote voice) alike.
 *
 * Inline volume decodes and re-encodes every frame, so the source's own bitrate never reaches Discord:
 * without `bitrate` ('64k', '96k') the encoder picks its own, about 99 kbps for every plan.
 */
function createBufferedResource(stream, volumePercent = 100, bitrate = null) {
    const isWebm = stream && stream.streamType === 'webm/opus';
    const demuxer = isWebm
        ? new prism.opus.WebmDemuxer({ readableHighWaterMark: 250 })
        : new prism.opus.OggDemuxer({ readableHighWaterMark: 250 });

    stream.on('error', (err) => {
        try { demuxer.destroy(err); } catch {}
    });
    demuxer.on('error', (err) => {
        console.error(`[AudioDemuxer] ${isWebm ? 'Webm' : 'Ogg'} demuxer stream error:`, err.message);
    });

    const demuxed = stream.pipe(demuxer);
    demuxed.kill = () => {
        try {
            if (stream.kill) stream.kill();
            else if (stream.destroy) stream.destroy();
        } catch {}
        try { demuxer.destroy(); } catch {}
    };

    const resource = createAudioResource(demuxed, { inputType: StreamType.Opus, inlineVolume: true });
    if (resource.volume) {
        resource.volume.setVolume(Math.max(0, (volumePercent ?? 100) / 100));
    }
    const bitsPerSecond = parseBitrate(bitrate);
    if (bitsPerSecond && resource.encoder) {
        try {
            resource.encoder.setBitrate(bitsPerSecond);
        } catch (err) {
            console.warn(`[OpusResource] Could not set the bitrate to ${bitrate}:`, err.message);
        }
    }

    return { resource, stream: demuxed };
}

/** '64k' -> 64000; null for anything that is not a bitrate. */
function parseBitrate(value) {
    const match = /^(\d+)k$/i.exec(String(value ?? '').trim());
    return match ? Number(match[1]) * 1000 : null;
}

module.exports = { createBufferedResource, parseBitrate };
