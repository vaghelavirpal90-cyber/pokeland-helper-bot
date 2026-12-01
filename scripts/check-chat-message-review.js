const assert = require("node:assert/strict");
const { parseDiscordMessageUrl, isAllowedReviewChannel } = require("../src/chat-message-review");

assert.deepEqual(
  parseDiscordMessageUrl("https://discord.com/channels/12345678901234567/22345678901234567/32345678901234567"),
  { guildId: "12345678901234567", channelId: "22345678901234567", messageId: "32345678901234567" }
);
assert.equal(parseDiscordMessageUrl("https://example.com/channels/12345678901234567/22345678901234567/32345678901234567"), null);
assert.equal(parseDiscordMessageUrl("https://discord.com/channels/@me/22345678901234567/32345678901234567"), null);
assert.equal(isAllowedReviewChannel("1556520409267183616", "General"), true);
assert.equal(isAllowedReviewChannel("1543303625994928219", "Tips tricks game ka"), true);
assert.equal(isAllowedReviewChannel("1546169052043546774", "Guide channel"), true);
assert.equal(isAllowedReviewChannel("999999999999999999", "general-chat"), true);
assert.equal(isAllowedReviewChannel("999999999999999999", "random"), false);
console.log("Single-message review tests passed.");
