const { spawn } = require('child_process');

/**
 * Loudness normalization. A cached track is measured once (EBU R128), and playback scales its
 * volume so every song lands near the same loudness. Songs are only boosted as far as their own
 * peak allows, so normalization never adds clipping.
 */
const MAX_CUT_DB = -12;
const MAX_BOOST_DB = 6;
const PEAK_CEILING_DB = -1;
const SILENCE_LUFS = -50;

function isEnabled() {
    return (process.env.LOUDNESS_NORMALIZE || 'on').toLowerCase().trim() !== 'off';
}

function targetLufs() {
    const configured = parseFloat(process.env.LOUDNESS_TARGET_LUFS);
    return Number.isFinite(configured) ? configured : -14;
}

/** Reads ffmpeg's ebur128 summary; null when it has none. */
function parseSummary(stderr) {
    const summary = String(stderr || '').split('Summary:').pop();
    const lufs = summary.match(/\bI:\s*(-?[\d.]+)\s*LUFS/);
    const peak = summary.match(/\bPeak:\s*(-?[\d.]+)\s*dBFS/);
    if (!lufs) return null;
    return { lufs: parseFloat(lufs[1]), peak: peak ? parseFloat(peak[1]) : 0 };
}

/** Linear volume factor for a measured track; 1 when unknown, silent or disabled. */
function gainFor(measured, target = targetLufs()) {
    if (!isEnabled() || !measured || !Number.isFinite(measured.lufs) || measured.lufs < SILENCE_LUFS) return 1;
    let db = target - measured.lufs;
    if (db > 0) {
        const headroom = Math.max(0, PEAK_CEILING_DB - (Number.isFinite(measured.peak) ? measured.peak : 0));
        db = Math.min(db, headroom, MAX_BOOST_DB);
    }
    return Math.pow(10, Math.max(MAX_CUT_DB, db) / 20);
}

/** Decodes the file at low priority (about 1.5s of CPU for a 7 minute song). Resolves null on failure. */
function measure(ffmpegPath, filePath, timeoutMs = 45000) {
    return new Promise((resolve) => {
        const args = ['-nostdin', '-hide_banner', '-nostats', '-i', filePath, '-vn', '-af', 'ebur128=peak=sample:framelog=quiet', '-f', 'null', '-'];
        const proc = process.platform === 'linux'
            ? spawn('/usr/bin/nice', ['-n', '19', ffmpegPath, ...args])
            : spawn(ffmpegPath, args, { windowsHide: true });
        let stderr = '';
        const timer = setTimeout(() => { try { proc.kill('SIGKILL'); } catch {} }, timeoutMs);
        proc.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-4000); });
        proc.on('error', () => { clearTimeout(timer); resolve(null); });
        proc.on('close', (code) => { clearTimeout(timer); resolve(code === 0 ? parseSummary(stderr) : null); });
    });
}

module.exports = { isEnabled, parseSummary, gainFor, measure };
