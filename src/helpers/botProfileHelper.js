const { ActivityType } = require('discord.js');
const subscriptionManager = require('../billing/subscriptionManager');
const pkg = require('../../package.json');

const ACTIVITY_TYPE_MAP = {
    LISTENING: ActivityType.Listening,
    PLAYING: ActivityType.Playing,
    WATCHING: ActivityType.Watching,
    COMPETING: ActivityType.Competing
};

const DEFAULT_BIO_TEMPLATE = 'บอทเพลงไทย /ghelp /gplay\nปลดล็อก Supporter: /gdonate\n{webUrl}';

function getDefaultActivityText() {
    const ver = process.env.BOT_VERSION || pkg.version || '1.0.0';
    return `/ghelp | V${ver}`;
}

function getProfileConfig() {
    const config = subscriptionManager.getConfig() || {};
    return {
        bio: typeof config.botBio === 'string' && config.botBio.trim()
            ? config.botBio
            : DEFAULT_BIO_TEMPLATE,
        activityText: typeof config.botActivityText === 'string' && config.botActivityText.trim()
            ? config.botActivityText
            : getDefaultActivityText(),
        activityType: ACTIVITY_TYPE_MAP[config.botActivityType] !== undefined
            ? config.botActivityType
            : 'LISTENING'
    };
}

function resolveBioTemplate(template, client, registeredCmds = null) {
    const raw = (template || DEFAULT_BIO_TEMPLATE).trim();
    const webUrl = `${subscriptionManager.getPublicWebUrl()}/`;
    let resolved = raw.replace(/\{webUrl\}/gi, webUrl);

    const cmdMap = new Map();
    const sources = [registeredCmds, client?.application?.commands?.cache];
    for (const src of sources) {
        if (!src || typeof src.values !== 'function') continue;
        for (const cmd of src.values()) {
            if (cmd?.name && cmd?.id && !cmdMap.has(cmd.name)) {
                cmdMap.set(cmd.name, cmd.id);
            }
        }
    }

    if (cmdMap.size > 0) {
        // Convert plain /command tokens (not part of URLs or existing </cmd:id>) into clickable Discord slash mentions
        resolved = resolved.replace(/(^|[\s:,(])\/([a-z0-9_-]{2,32})(?=$|[\s.,!?)])/gi, (match, prefix, cmdName) => {
            const id = cmdMap.get(cmdName.toLowerCase());
            if (!id) return match;
            return `${prefix}</${cmdName.toLowerCase()}:${id}>`;
        });
    }

    return resolved.slice(0, 400);
}

async function applyBotProfile(client, overrideProfile = null, registeredCmds = null) {
    if (!client || !client.user) {
        return { success: false, error: 'Discord client not ready' };
    }

    const profile = overrideProfile || getProfileConfig();
    const activityTypeKey = ACTIVITY_TYPE_MAP[profile.activityType] !== undefined ? profile.activityType : 'LISTENING';
    const activityText = (profile.activityText || getDefaultActivityText()).trim().slice(0, 128);

    // 1. Update Live Presence
    try {
        client.user.setPresence({
            status: 'online',
            activities: activityText ? [{
                name: activityText,
                type: ACTIVITY_TYPE_MAP[activityTypeKey]
            }] : []
        });
    } catch (err) {
        console.warn('[BotProfile] Failed to set presence:', err.message);
    }

    // 2. Update Application Description (Bio)
    let resolvedBio = '';
    try {
        if (!registeredCmds && client.application?.commands?.cache?.size === 0) {
            await client.application.commands.fetch().catch(() => {});
        }
        resolvedBio = resolveBioTemplate(profile.bio, client, registeredCmds);
        await client.application.fetch().catch(() => {});
        if (client.application && client.application.description !== resolvedBio) {
            await client.application.edit({ description: resolvedBio });
            console.log('[BotProfile] Synced Bot Bio & Presence to Discord.');
        }
    } catch (err) {
        console.warn('[BotProfile] Failed to update application bio:', err.message);
        return { success: false, error: err.message, bio: resolvedBio, activityText, activityType: activityTypeKey };
    }

    return {
        success: true,
        profile: {
            bio: profile.bio,
            resolvedBio,
            activityText,
            activityType: activityTypeKey
        }
    };
}

module.exports = {
    DEFAULT_BIO_TEMPLATE,
    getProfileConfig,
    resolveBioTemplate,
    applyBotProfile
};
