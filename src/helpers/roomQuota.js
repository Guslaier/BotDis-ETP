const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const subscriptionManager = require('../billing/subscriptionManager');
const i18n = require('./i18nHelper');

/**
 * Every command or button that can open a room asks here first.
 * @returns {object|null} the reply that explains why no room can be opened, or null when one can
 */
function refusal(interaction, kazagumo, client) {
    const guildId = interaction.guildId || interaction.guild.id;
    const slot = subscriptionManager.checkStreamSlot(guildId, kazagumo, client);
    if (slot.allowed) return null;

    let text = slot.message;
    if (slot.reason === 'FREE_SLOTS_FULL') text = i18n.t(guildId, 'SLOTS_FULL', { current: slot.current, max: slot.max });
    else if (slot.reason === 'CLUSTER_FULL') text = i18n.t(guildId, 'CLUSTER_FULL');

    const donateUrl = `${subscriptionManager.getPublicWebUrl()}/donate?guild=${guildId}&guildId=${guildId}&userId=${interaction.user.id}`;
    return {
        embeds: [new EmbedBuilder().setColor('#FFD600').setTitle(i18n.t(guildId, 'SLOTS_FULL_TITLE')).setDescription(text)],
        components: [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setLabel(i18n.t(guildId, 'DONATE_BTN_LABEL')).setStyle(ButtonStyle.Link).setURL(donateUrl)
        )]
    };
}

module.exports = { refusal };
