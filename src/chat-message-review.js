const ALLOWED_CHANNEL_IDS = new Set([
  "1556520409267183616", // General
  "1543303625994928219", // Tips tricks game
  "1546169052043546774"  // Guide channel
]);
const ALLOWED_CHANNEL_NAMES = new Set(["general-chat", "pokeland-chat"]);

function parseDiscordMessageUrl(value) {
  let url;
  try {
    url = new URL(String(value || "").trim());
  } catch {
    return null;
  }

  if (!["discord.com", "www.discord.com", "ptb.discord.com", "canary.discord.com"].includes(url.hostname)) return null;
  const match = url.pathname.match(/^\\/channels\\/(\\d{15,25})\\/(\\d{15,25})\\/(\\d{15,25})\\/?$/);
  if (!match) return null;
  return { guildId: match[1], channelId: match[2], messageId: match[3] };
}

function isAllowedReviewChannel(channelId, channelName) {
  return ALLOWED_CHANNEL_IDS.has(String(channelId || "")) ||
    ALLOWED_CHANNEL_NAMES.has(String(channelName || "").toLowerCase());
}

module.exports = { parseDiscordMessageUrl, isAllowedReviewChannel };
