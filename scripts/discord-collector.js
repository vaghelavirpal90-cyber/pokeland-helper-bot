const fs = require("node:fs");
const path = require("node:path");
const { Client, GatewayIntentBits, Events, ChannelType } = require("discord.js");

const DATA_PATH = path.join(__dirname, "..", "data", "discord-collected-data.json");
const ALLOWED_CHANNEL_IDS = [
  "1556520409267183616", // General
  "1543303625994928219", // Tips tricks game (forum or text channel)
  "1546169052043546774"  // Guide
];

function compareSnowflakes(a, b) {
  const left = BigInt(String(a));
  const right = BigInt(String(b));
  return left < right ? -1 : left > right ? 1 : 0;
}

function newestSnowflake(current, candidate) {
  if (!candidate) return current || null;
  if (!current || compareSnowflakes(candidate, current) > 0) return String(candidate);
  return String(current);
}

function serializeMessage(message, parentChannel, thread = null) {
  return {
    id: message.id,
    guildId: message.guildId || parentChannel.guildId || null,
    channelId: message.channelId,
    channelName: parentChannel.name,
    parentChannelId: thread ? parentChannel.id : null,
    threadId: thread ? thread.id : null,
    threadName: thread ? thread.name : null,
    url: message.url,
    createdAt: message.createdAt ? message.createdAt.toISOString() : null,
    editedAt: message.editedAt ? message.editedAt.toISOString() : null,
    author: {
      id: message.author?.id || null,
      username: message.author?.username || null,
      globalName: message.author?.globalName || null,
      bot: Boolean(message.author?.bot)
    },
    content: message.content || "",
    attachments: [...(message.attachments?.values?.() || [])].map(item => ({
      id: item.id,
      filename: item.name || null,
      contentType: item.contentType || null,
      size: item.size || null,
      url: item.url,
      proxyUrl: item.proxyURL || null
    })),
    embeds: (message.embeds || []).map(embed => ({
      title: embed.title || null,
      description: embed.description || null,
      url: embed.url || null,
      type: embed.type || null
    })),
    reference: message.reference ? {
      messageId: message.reference.messageId || null,
      channelId: message.reference.channelId || null,
      guildId: message.reference.guildId || null
    } : null
  };
}

async function fetchAllMessages(channel, afterId = null) {
  const collected = [];
  let cursor = afterId ? String(afterId) : null;
  let before = null;

  while (true) {
    const options = { limit: 100 };
    if (cursor) options.after = cursor;
    else if (before) options.before = before;

    const page = await channel.messages.fetch(options);
    if (!page.size) break;

    const batch = [...page.values()].sort((a, b) => compareSnowflakes(a.id, b.id));
    collected.push(...batch);

    if (cursor) {
      const nextCursor = batch[batch.length - 1].id;
      if (nextCursor === cursor || batch.length < 100) break;
      cursor = nextCursor;
    } else {
      const nextCursor = batch[0].id;
      if (nextCursor === before || batch.length < 100) break;
      before = nextCursor;
    }
  }

  return collected.sort((a, b) => compareSnowflakes(a.id, b.id));
}

async function fetchForumThreads(forum) {
  const threads = new Map();
  const active = await forum.threads.fetchActive();
  for (const thread of active.threads.values()) threads.set(thread.id, thread);

  let before;
  for (let pageNumber = 0; pageNumber < 1000; pageNumber++) {
    const page = await forum.threads.fetchArchived({ type: "public", limit: 100, before });
    for (const thread of page.threads.values()) threads.set(thread.id, thread);
    if (!page.hasMore || !page.threads.size) break;

    const oldest = [...page.threads.values()].reduce((a, b) =>
      a.archiveTimestamp <= b.archiveTimestamp ? a : b
    );
    const nextBefore = oldest.archiveTimestamp ? new Date(oldest.archiveTimestamp) : null;
    if (!nextBefore || (before && nextBefore.getTime() >= before.getTime())) break;
    before = nextBefore;
  }

  return [...threads.values()];
}

function loadDataset(guildId) {
  if (!fs.existsSync(DATA_PATH)) {
    return { schemaVersion: 1, guildId, updatedAt: null, channels: {} };
  }

  const parsed = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
  if (!parsed || parsed.schemaVersion !== 1 || typeof parsed.channels !== "object" || !parsed.channels) {
    throw new Error("Existing discord-collected-data.json has an unsupported or invalid structure; refusing to overwrite it.");
  }
  if (parsed.guildId && parsed.guildId !== guildId) {
    throw new Error("Existing dataset belongs to a different GUILD_ID; refusing to mix server data.");
  }
  parsed.guildId = guildId;
  return parsed;
}

async function collectChannel(channel, dataset) {
  const previous = dataset.channels[channel.id] || {
    name: channel.name,
    type: String(channel.type),
    latestMessageId: null,
    threads: {},
    messages: []
  };

  if (!Array.isArray(previous.messages)) previous.messages = [];
  if (!previous.threads || typeof previous.threads !== "object") previous.threads = {};

  const messageMap = new Map(previous.messages.map(message => [message.id, message]));
  let latestMessageId = previous.latestMessageId || null;
  let newCount = 0;

  async function collectFrom(source, thread = null, cursor = null) {
    const messages = await fetchAllMessages(source, cursor);
    for (const message of messages) {
      const record = serializeMessage(message, channel, thread);
      if (!messageMap.has(record.id)) newCount++;
      messageMap.set(record.id, record);
      latestMessageId = newestSnowflake(latestMessageId, record.id);
    }
    return messages.length ? messages[messages.length - 1].id : cursor;
  }

  if (channel.type === ChannelType.GuildForum) {
    const threads = await fetchForumThreads(channel);
    for (const thread of threads) {
      const oldThread = previous.threads[thread.id] || {};
      const latestThreadMessageId = await collectFrom(thread, thread, oldThread.latestMessageId || null);
      previous.threads[thread.id] = {
        name: thread.name,
        archived: Boolean(thread.archived),
        latestMessageId: newestSnowflake(oldThread.latestMessageId || null, latestThreadMessageId)
      };
    }
  } else if (channel.isTextBased() && channel.messages) {
    const latest = await collectFrom(channel, null, previous.latestMessageId || null);
    latestMessageId = newestSnowflake(latestMessageId, latest);
  } else {
    throw new Error("Configured channel " + channel.id + " is not a supported text or forum channel.");
  }

  previous.name = channel.name;
  previous.type = String(channel.type);
  previous.latestMessageId = latestMessageId;
  previous.collectedAt = new Date().toISOString();
  previous.messages = [...messageMap.values()].sort((a, b) => compareSnowflakes(a.id, b.id));
  dataset.channels[channel.id] = previous;

  console.log("CHANNEL_COLLECTED=" + channel.id + " NEW_MESSAGES=" + newCount + " TOTAL_MESSAGES=" + previous.messages.length);
}

async function main() {
  const token = process.env.DISCORD_TOKEN;
  const guildId = process.env.GUILD_ID;
  if (!token || !guildId) throw new Error("Missing required GitHub Actions secrets: DISCORD_TOKEN and GUILD_ID.");

  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent]
  });

  try {
    const ready = new Promise((resolve, reject) => {
      client.once(Events.ClientReady, resolve);
      client.once(Events.Error, reject);
    });
    await client.login(token);
    await Promise.race([
      ready,
      new Promise((_, reject) => setTimeout(() => reject(new Error("Discord connection timed out after 45 seconds.")), 45000))
    ]);

    const guild = await client.guilds.fetch(guildId);
    await guild.fetch();
    const dataset = loadDataset(guildId);

    for (const channelId of ALLOWED_CHANNEL_IDS) {
      const channel = await client.channels.fetch(channelId);
      if (!channel || channel.guildId !== guildId) {
        throw new Error("Channel " + channelId + " is missing or is not part of the configured server.");
      }
      await collectChannel(channel, dataset);
    }

    dataset.updatedAt = new Date().toISOString();
    fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
    fs.writeFileSync(DATA_PATH, JSON.stringify(dataset, null, 2) + "\n", "utf8");

    const total = Object.values(dataset.channels).reduce((sum, channel) => sum + channel.messages.length, 0);
    console.log("DISCORD_DATA_COLLECTION=SUCCESS");
    console.log("SERVER=" + guild.name);
    console.log("TOTAL_STORED_MESSAGES=" + total);
    console.log("DATA_FILE=data/discord-collected-data.json");
  } finally {
    client.destroy();
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error("DISCORD_DATA_COLLECTION=FAILED");
    console.error(error.stack || error.message);
    process.exitCode = 1;
  });
}

module.exports = { compareSnowflakes, newestSnowflake, serializeMessage, fetchAllMessages, fetchForumThreads };
