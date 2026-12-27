const { EmbedBuilder } = require('discord.js');
const settingsManager = require('../src/helpers/settingsManager');
const i18n = require('../src/helpers/i18nHelper');

module.exports = {
    data: {
        name: 'gdj',
        description: 'Set, clear, or view the DJ role that controls playback',
        default_member_permissions: '32', // Manage Server
        options: [
            {
                name: 'role',
                type: 8, // ROLE
                description: 'Only this role controls playback; everyone else votes to skip',
                required: false,
            },
            {
                name: 'clear',
                type: 5, // BOOLEAN
                description: 'Remove the DJ role so everyone in the voice channel has control',
                required: false,
            },
        ],
    },
    run: async (client, interaction) => {
        const guildId = interaction.guild.id;
        const embed = new EmbedBuilder().setColor('#00FF88');
        const role = interaction.options.getRole('role');
        const clear = interaction.options.getBoolean('clear');

        // @everyone as the DJ role means the same as having none.
        if (clear || (role && role.id === guildId)) {
            settingsManager.setGuildDjRole(guildId, null);
            embed.setDescription(i18n.t(guildId, 'DJ_CLEARED'));
        } else if (role) {
            settingsManager.setGuildDjRole(guildId, role.id);
            embed.setDescription(i18n.t(guildId, 'DJ_SET', { role: `<@&${role.id}>` }));
        } else {
            const current = settingsManager.getGuildDjRole(guildId);
            embed.setDescription(current
                ? i18n.t(guildId, 'DJ_CURRENT', { role: `<@&${current}>` })
                : i18n.t(guildId, 'DJ_NONE'));
        }
        return interaction.reply({ embeds: [embed], flags: 64 });
    }
};
