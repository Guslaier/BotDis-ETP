const { EmbedBuilder } = require('discord.js');
const settingsManager = require('../src/helpers/settingsManager');
const subscriptionManager = require('../src/billing/subscriptionManager');
const i18n = require('../src/helpers/i18nHelper');
const planQueue = require('../src/helpers/planQueue');
const roomQuota = require('../src/helpers/roomQuota');

module.exports = {
    data: {
        name: 'gskipplay',
        description: 'Skip current track and immediately play new query',
        options: [
            {
                name: 'query',
                type: 3, // STRING
                description: 'Song title, artist, or music URL to play now',
                required: true,
            },
        ],
    },
    run: async (client, interaction, kazagumo) => {
        const voiceChannel = interaction.member?.voice?.channel;
        const guildId = interaction.guild.id;
        const embed = new EmbedBuilder().setColor('#00FF88');

        if (!voiceChannel) {
            embed.setDescription(i18n.t(guildId, 'VOICE_JOIN_REQUIRED'));
            return interaction.reply({ embeds: [embed], flags: 64 });
        }

        const refused = roomQuota.refusal(interaction, kazagumo, client);
        if (refused) return interaction.reply(refused);

        const tierConfig = subscriptionManager.getTierConfig(guildId);
        const query = interaction.options.getString('query');
        await interaction.deferReply();

        let player = kazagumo.players.get(guildId);
        if (!player) {
            player = await kazagumo.createPlayer({
                guildId: guildId,
                textId: interaction.channel.id,
                voiceId: voiceChannel.id,
                volume: settingsManager.getGuildVolume(guildId)
            });
        }

        const result = await kazagumo.search(query, {
            requester: interaction.user,
            player,
            playNow: true
        });

        if (!result.tracks.length) {
            embed.setDescription(i18n.t(guildId, 'TRACK_NOT_FOUND'));
            return interaction.followUp({ embeds: [embed] });
        }

        if (result.type === 'PLAYLIST') {
            const outcome = planQueue.addPlaylistNext(player, result.tracks, tierConfig);
            const notes = planQueue.leftOutNotes(guildId, outcome, tierConfig);
            if (!outcome.added.length) {
                embed.setColor('#FFD600').setDescription(notes.trim());
                return interaction.followUp({ embeds: [embed] });
            }
            if (player.playing || player._starting) {
                player.skip();
            } else {
                player.play();
            }
            embed.setDescription(i18n.t(guildId, 'SKIPPLAY_PLAYLIST', { title: result.playlistName || 'Playlist' }) + notes);
            await interaction.followUp({ embeds: [embed] });
        } else {
            const track = result.tracks[0];
            if (subscriptionManager.exceedsSongLimit(track, tierConfig)) {
                const durationMin = Math.floor((track.duration || 0) / 60);
                embed.setColor('#FFD600')
                    .setTitle(i18n.t(guildId, 'SONG_TOO_LONG_TITLE'))
                    .setDescription(i18n.t(guildId, 'SONG_TOO_LONG', { duration: `${durationMin} min` }));
                return interaction.followUp({ embeds: [embed] });
            }

            player.queue.unshift(track);
            
            if (player.playing || player._starting) {
                player.skip();
            } else {
                player.play();
            }

            embed.setDescription(i18n.t(guildId, 'SKIPPLAY_TRACK', { title: track.title }));
            await interaction.followUp({ embeds: [embed] });
        }
    }
};
