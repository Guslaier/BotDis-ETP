const fs = require('fs');
const path = require('path');

const dataDir = path.resolve(__dirname, '../../data');
const filePath = path.join(dataDir, 'guildSettings.json');

const DEFAULT_VOLUME = parseInt(process.env.DEFAULT_VOLUME, 10) || 100;

class SettingsManager {
    constructor() {
        this.cache = new Map();
        this._dirty = false;
        this._saveTimer = null;
        this._saving = false;
        this._init();

        process.on('exit', () => {
            this.flushSync();
        });
    }

    _init() {
        try {
            if (!fs.existsSync(dataDir)) {
                fs.mkdirSync(dataDir, { recursive: true });
            }
            if (fs.existsSync(filePath)) {
                const raw = fs.readFileSync(filePath, 'utf8');
                const parsed = JSON.parse(raw);
                for (const [guildId, settings] of Object.entries(parsed)) {
                    this.cache.set(guildId, settings);
                }
            }
        } catch (err) {
            console.error('[SettingsManager] Init error:', err.message);
        }
    }

    _save() {
        this._dirty = true;
        if (this._saveTimer) return;
        this._saveTimer = setTimeout(() => {
            this._saveTimer = null;
            this._flushAsync();
        }, 200);
        if (this._saveTimer.unref) this._saveTimer.unref();
    }

    async _flushAsync() {
        if (!this._dirty) return;
        if (this._saving) {
            this._save();
            return;
        }
        this._saving = true;
        this._dirty = false;
        try {
            const obj = Object.fromEntries(this.cache.entries());
            const tempPath = `${filePath}.tmp`;
            await fs.promises.writeFile(tempPath, JSON.stringify(obj, null, 2), 'utf8');
            await fs.promises.rename(tempPath, filePath);
        } catch (err) {
            console.error('[SettingsManager] Async save error:', err.message);
            this._dirty = true;
        } finally {
            this._saving = false;
            if (this._dirty && !this._saveTimer) this._save();
        }
    }

    flushSync() {
        if (!this._dirty) return;
        if (this._saveTimer) {
            clearTimeout(this._saveTimer);
            this._saveTimer = null;
        }
        this._dirty = false;
        try {
            const obj = Object.fromEntries(this.cache.entries());
            const tempPath = `${filePath}.tmp`;
            fs.writeFileSync(tempPath, JSON.stringify(obj, null, 2), 'utf8');
            fs.renameSync(tempPath, filePath);
        } catch (err) {
            console.error('[SettingsManager] Sync flush error:', err.message);
        }
    }

    getGuildSettings(guildId) {
        if (!guildId) return { volume: DEFAULT_VOLUME };
        let settings = this.cache.get(guildId);
        if (!settings) {
            settings = { volume: DEFAULT_VOLUME };
            this.cache.set(guildId, settings);
        }
        return settings;
    }

    getGuildVolume(guildId) {
        const settings = this.getGuildSettings(guildId);
        return typeof settings.volume === 'number' ? settings.volume : DEFAULT_VOLUME;
    }

    setGuildVolume(guildId, volume) {
        if (!guildId || typeof volume !== 'number' || isNaN(volume)) return DEFAULT_VOLUME;
        const boundedVolume = Math.min(150, Math.max(0, Math.round(volume)));
        const settings = this.getGuildSettings(guildId);
        settings.volume = boundedVolume;
        this.cache.set(guildId, settings);
        this._save();
        return boundedVolume;
    }

    getGuildAutoplay(guildId) {
        const settings = this.getGuildSettings(guildId);
        return Boolean(settings.autoplay);
    }

    setGuildAutoplay(guildId, autoplay) {
        if (!guildId) return false;
        const settings = this.getGuildSettings(guildId);
        settings.autoplay = Boolean(autoplay);
        this.cache.set(guildId, settings);
        this._save();
        return settings.autoplay;
    }

    getGuildDjRole(guildId) {
        return this.getGuildSettings(guildId).djRoleId || null;
    }

    setGuildDjRole(guildId, roleId) {
        if (!guildId) return null;
        const settings = this.getGuildSettings(guildId);
        if (roleId) settings.djRoleId = roleId;
        else delete settings.djRoleId;
        this.cache.set(guildId, settings);
        this._save();
        return roleId || null;
    }

    getGuildNotifications(guildId) {
        if (!guildId) return true;
        const settings = this.getGuildSettings(guildId);
        return settings.notifications !== false && !settings.disableNotifications;
    }

    setGuildNotifications(guildId, enabled) {
        if (!guildId) return true;
        const settings = this.getGuildSettings(guildId);
        settings.notifications = Boolean(enabled);
        settings.disableNotifications = !enabled;
        this.cache.set(guildId, settings);
        this._save();
        return settings.notifications;
    }

    getGuildLanguage(guildId, guild = null) {
        const settings = this.getGuildSettings(guildId);
        if (settings.language === 'en' || settings.language === 'th') {
            return settings.language;
        }

        // Auto-detect based on Guild preferredLocale if available
        if (guild && guild.preferredLocale) {
            return guild.preferredLocale.toLowerCase().startsWith('th') ? 'th' : 'en';
        }

        // Default fallback: English (International standard)
        return 'en';
    }

    setGuildLanguage(guildId, language) {
        if (!guildId) return 'en';
        const valid = (language === 'en' || language === 'th') ? language : 'en';
        const settings = this.getGuildSettings(guildId);
        settings.language = valid;
        this.cache.set(guildId, settings);
        this._save();
        return valid;
    }
}

module.exports = new SettingsManager();

