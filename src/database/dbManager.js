const fs = require('fs');
const path = require('path');

const dataDir = path.resolve(__dirname, '../../data');

class DatabaseManager {
    constructor() {
        this.cache = new Map();
        this._dirty = new Set();
        this._timers = new Map();
        this._inFlight = new Set();
        this._dirReady = false;
        this._ensureDataDir();
        this._initCollections();

        process.on('exit', () => {
            this.flushAllSync();
        });
    }

    _ensureDataDir() {
        if (this._dirReady) return;
        try {
            if (!fs.existsSync(dataDir)) {
                fs.mkdirSync(dataDir, { recursive: true });
            }
            this._dirReady = true;
        } catch (err) {
            console.error('[DBManager] Failed to create data directory:', err.message);
        }
    }

    _initCollections() {
        const collections = ['subscriptions', 'campaigns', 'transactions', 'billingConfig', 'bannedGuilds', 'nodesConfig', 'nodesRegistry', 'featureFlags', 'systemCampaigns'];
        for (const col of collections) {
            const filePath = path.join(dataDir, `${col}.json`);
            if (fs.existsSync(filePath)) {
                try {
                    const content = fs.readFileSync(filePath, 'utf8');
                    this.cache.set(col, JSON.parse(content));
                } catch (err) {
                    console.error(`[DBManager] Error reading ${col}.json, attempting backup restore:`, err.message);
                    const bakPath = path.join(dataDir, `${col}.json.bak`);
                    if (fs.existsSync(bakPath)) {
                        try {
                            const bakContent = fs.readFileSync(bakPath, 'utf8');
                            this.cache.set(col, JSON.parse(bakContent));
                        } catch {
                            this.cache.set(col, {});
                        }
                    } else {
                        this.cache.set(col, {});
                    }
                }
            } else {
                this.cache.set(col, {});
                this.saveSync(col);
            }
        }
    }

    get(collection, key) {
        const col = this.cache.get(collection);
        if (!col) return null;
        if (key === undefined) return col;
        return col[key] || null;
    }

    set(collection, key, value) {
        let col = this.cache.get(collection);
        if (!col) {
            col = {};
            this.cache.set(collection, col);
        }
        col[key] = value;
        this.save(collection);
        return value;
    }

    delete(collection, key) {
        const col = this.cache.get(collection);
        if (!col || !(key in col)) return false;
        delete col[key];
        this.save(collection);
        return true;
    }

    /**
     * Debounced non-blocking atomic write to disk so hot-path mutations never stall audio UDP frames.
     */
    save(collection) {
        this._dirty.add(collection);
        if (this._timers.has(collection)) return true;

        const timer = setTimeout(() => {
            this._timers.delete(collection);
            this._flushAsync(collection);
        }, 150);
        if (timer.unref) timer.unref();
        this._timers.set(collection, timer);
        return true;
    }

    async _flushAsync(collection) {
        if (!this._dirty.has(collection)) return;
        if (this._inFlight.has(collection)) {
            this.save(collection);
            return;
        }

        this._inFlight.add(collection);
        this._dirty.delete(collection);

        try {
            this._ensureDataDir();
            const colData = this.cache.get(collection) || {};
            const targetPath = path.join(dataDir, `${collection}.json`);
            const tempPath = path.join(dataDir, `${collection}.json.tmp`);
            const bakPath = path.join(dataDir, `${collection}.json.bak`);

            const jsonStr = JSON.stringify(colData, null, 2);
            await fs.promises.writeFile(tempPath, jsonStr, 'utf8');

            try {
                await fs.promises.copyFile(targetPath, bakPath);
            } catch {}

            await fs.promises.rename(tempPath, targetPath);
        } catch (err) {
            console.error(`[DBManager] Async atomic save failed for ${collection}:`, err.message);
            this._dirty.add(collection);
        } finally {
            this._inFlight.delete(collection);
            if (this._dirty.has(collection) && !this._timers.has(collection)) {
                this.save(collection);
            }
        }
    }

    saveSync(collection) {
        try {
            this._ensureDataDir();
            const timer = this._timers.get(collection);
            if (timer) {
                clearTimeout(timer);
                this._timers.delete(collection);
            }
            this._dirty.delete(collection);

            const colData = this.cache.get(collection) || {};
            const targetPath = path.join(dataDir, `${collection}.json`);
            const tempPath = path.join(dataDir, `${collection}.json.tmp`);
            const bakPath = path.join(dataDir, `${collection}.json.bak`);

            const jsonStr = JSON.stringify(colData, null, 2);
            fs.writeFileSync(tempPath, jsonStr, 'utf8');

            if (fs.existsSync(targetPath)) {
                try {
                    fs.copyFileSync(targetPath, bakPath);
                } catch {}
            }

            fs.renameSync(tempPath, targetPath);
            return true;
        } catch (err) {
            console.error(`[DBManager] Sync atomic save failed for ${collection}:`, err.message);
            return false;
        }
    }

    flushAllSync() {
        for (const collection of Array.from(this._dirty)) {
            this.saveSync(collection);
        }
    }
}

module.exports = new DatabaseManager();
