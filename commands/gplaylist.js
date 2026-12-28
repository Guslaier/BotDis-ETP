const { EmbedBuilder } = require('discord.js');
const settingsManager = require('../src/helpers/settingsManager');
const subscriptionManager = require('../src/billing/subscriptionManager');
const i18n = require('../src/helpers/i18nHelper');
const roomQuota = require('../src/helpers/roomQuota');
const planQueue = require('../src/helpers/planQueue');

module.exports = {
    data: {
        name: 'gplaylist',
        description: 'Load full playlist from YouTube or SoundCloud into queue',
        options: [
            {
                name: 'query',
                type: 3, // STRING
                description: 'Playlist URL or search query',
                required: true,
            },
            {
                name: 'limit',
                type: 4, // INTEGER
                description: 'Maximum tracks to import into queue (Free: 1-5, Supporter: 1-25)',
                required: false,
                min_value: 1,
                max_value: 25,
            },
        ],
    },
    run: async (client, interaction, kazagumo) => {
        const guildId = interaction.guild.id;
        const featureManager = require('../src/helpers/featureManager');
        const access = featureManager.checkAccess('playlist', guildId);
        if (!access.allowed) {
            const isSupporterOnly = access.mode === 'supporter_only';
            const blockEmbed = new EmbedBuilder()
                .setColor(isSupporterOnly ? '#FF2E93' : '#EF4444')
                .setTitle(access.title || (isSupporterOnly ? i18n.t(guildId, 'FEATURE_SUPPORTER_TITLE') : i18n.t(guildId, 'FEATURE_MAINTENANCE_TITLE')))
                .setDescription(access.reason);
            return interaction.reply({ embeds: [blockEmbed], flags: 64 });
        }

        const voiceChannel = interaction.member?.voice?.channel;
        const embed = new EmbedBuilder().setColor('#00FF88');

        if (!voiceChannel) {
            embed.setDescription(i18n.t(guildId, 'VOICE_JOIN_REQUIRED'));
            return interaction.reply({ embeds: [embed], flags: 64 });
        }

        // 1. Slot Guard Check
        const refused = roomQuota.refusal(interaction, kazagumo, client);
        if (refused) return interaction.reply(refused);

        const tierConfig = subscriptionManager.getTierConfig(interaction.guild.id);
        const maxPlaylistAllowed = tierConfig.maxPlaylistTracks;
        const requestedLimit = interaction.options.getInteger('limit');
        const limit = requestedLimit ? Math.min(requestedLimit, maxPlaylistAllowed) : maxPlaylistAllowed;
        const query = interaction.options.getString('query');
        await interaction.deferReply();

        let player = kazagumo.players.get(interaction.guild.id);
        if (!player) {
            player = await kazagumo.createPlayer({
                guildId: interaction.guild.id,
                textId: interaction.channel.id,
                voiceId: voiceChannel.id,
                volume: settingsManager.getGuildVolume(interaction.guild.id)
            });
        }

        const result = await kazagumo.search(query, {
            requester: interaction.user,
            forcePlaylist: true,
            limit
        });

        if (!result.tracks.length) {
            embed.setDescription(i18n.t(guildId, 'PLAYLIST_NOT_FOUND'));
            return interaction.followUp({ embeds: [embed] });
        }

        const outcome = planQueue.addPlaylist(player, result.tracks, tierConfig, limit);

        let desc = `📋 **${result.playlistName || 'Playlist'}**\n\n${i18n.t(guildId, 'PLAYLIST_ADDED')} (${outcome.added.length} tracks)`;
        if (!tierConfig.isSupporter) {
            desc += `\n*(${i18n.t(guildId, 'PLAYLIST_LIMIT_FREE')})*`;
        }
        if (requestedLimit && requestedLimit > maxPlaylistAllowed) {
            desc += `\n${i18n.t(guildId, 'PLAYLIST_LIMIT_WARNING', { limit: maxPlaylistAllowed })}`;
        }
        if (outcome.tooLong > 0) {
            desc += `\n${i18n.t(guildId, 'PLAYLIST_SKIPPED_30MIN', { count: outcome.tooLong })}`;
        }
        if (player.queue.length >= tierConfig.maxQueue) {
            desc += `\n*(${planQueue.queueFullText(guildId, tierConfig)})*`;
        }

        embed.setDescription(desc);
        await interaction.followUp({ embeds: [embed] });

        if (!player.playing && !player._starting && !player.paused) {
            try {
                await player.play();
            } catch (error) {
                console.error('[gplaylist] Play error:', error.message);
                return interaction.followUp({ content: i18n.t(guildId, 'PLAY_ERROR'), flags: 64 });
            }
        }
    }
};
