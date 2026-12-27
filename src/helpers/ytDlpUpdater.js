const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

/**
 * Keeps bin/yt-dlp current. Every machine that runs yt-dlp needs its own daily update:
 * the bot host and each audio node.
 */
const binPath = path.resolve(__dirname, process.platform === 'win32' ? '../../bin/yt-dlp.exe' : '../../bin/yt-dlp');
const UPDATE_HOUR = 4;

let lastRunDay = null;

function makeExecutable() {
    if (process.platform === 'win32') return;
    try { fs.chmodSync(binPath, 0o755); } catch {}
}

function runUpdate() {
    if (!fs.existsSync(binPath)) return;
    makeExecutable();
    console.log('[AutoUpdater] Executing scheduled daily yt-dlp update (04:00 AM)...');
    execFile(binPath, ['-U'], { timeout: 60000 }, (err, stdout, stderr) => {
        makeExecutable();
        if (err) {
            console.warn('[AutoUpdater] yt-dlp update failed:', err.message);
        } else {
            console.log('[AutoUpdater] yt-dlp update output:', (stdout || stderr || '').trim());
        }
    });
}

/** Runs the update once per day, during the 04:00 hour. Call it at least hourly. */
function checkDaily(now = new Date(), run = runUpdate) {
    const day = now.toDateString();
    if (now.getHours() !== UPDATE_HOUR || lastRunDay === day) return false;
    lastRunDay = day;
    run();
    return true;
}

function startDaily() {
    const timer = setInterval(() => checkDaily(), 60000);
    if (timer.unref) timer.unref();
    return timer;
}

module.exports = { checkDaily, startDaily, runUpdate };
