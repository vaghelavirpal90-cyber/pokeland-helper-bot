const assert = require("node:assert/strict");
const { compareSnowflakes, newestSnowflake, serializeMessage } = require("./discord-collector");

assert.equal(compareSnowflakes("100", "101"), -1);
assert.equal(compareSnowflakes("101", "100"), 1);
assert.equal(compareSnowflakes("100", "100"), 0);
assert.equal(newestSnowflake("100", "101"), "101");
assert.equal(newestSnowflake("101", "100"), "101");
assert.equal(newestSnowflake(null, "123"), "123");

const channel = { id: "200", guildId: "300", name: "general" };
const message = {
  id: "400",
  guildId: "300",
  channelId: "200",
  url: "https://discord.com/channels/300/200/400",
  createdAt: new Date("2026-12-02T00:00:00.000Z"),
  editedAt: null,
  author: { id: "500", username: "player", globalName: "Player", bot: false },
  content: "Xerneas build",
  attachments: new Map(),
  embeds: [],
  reference: null
};
const record = serializeMessage(message, channel);
assert.equal(record.content, "Xerneas build");
assert.equal(record.channelName, "general");
assert.equal(record.url, message.url);
assert.equal(record.threadId, null);
assert.deepEqual(record.attachments, []);
console.log("Discord collector checks passed.");
