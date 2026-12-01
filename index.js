const { searchKnowledge, inferGame } = require("./src/knowledge");
const { parseDiscordMessageUrl, isAllowedReviewChannel } = require("./src/chat-message-review");

const {
  Client,
  GatewayIntentBits,
  Partials,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  PermissionFlagsBits,
  ChannelType,
  WebhookClient
} = require("discord.js");

const token = process.env.DISCORD_TOKEN;
const clientId = process.env.CLIENT_ID;
const guildId = process.env.GUILD_ID;
const welcomeChannelId = process.env.WELCOME_CHANNEL_ID;
const welcomeBannerUrl = process.env.WELCOME_BANNER_URL || "";
const eventsChannelId = process.env.EVENTS_CHANNEL_ID;
const reminderWebhookUrl = process.env.REMINDER_WEBHOOK_URL || "";
const welcomeWebhookUrl = process.env.WELCOME_WEBHOOK_URL || "";
const reminderWebhook = reminderWebhookUrl ? new WebhookClient({ url: reminderWebhookUrl }) : null;
const welcomeWebhook = welcomeWebhookUrl ? new WebhookClient({ url: welcomeWebhookUrl }) : null;
const serverRolesChannelId = process.env.SERVER_ROLES_CHANNEL_ID || "1551503585496399872";
const tipsSourceForumId = process.env.TIPS_SOURCE_FORUM_ID || "1543303625994928219";
const knowledgeReviewChannelId = process.env.KNOWLEDGE_REVIEW_CHANNEL_ID || "";
const WEBSITE_URL = process.env.POKELAND_WEBSITE_URL || "https://pokeland-helper-3sm.pages.dev/";
const HKT = "Asia/Hong_Kong";
const REMINDER_CHECK_MS = 30000;
const REMINDER_LEAD_MS = 5 * 60 * 1000;
const sentReminderKeys = new Set();
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 12000;
const CACHE_MS = 60 * 1000;

if (!token || !clientId || !guildId) {
  console.error("Missing required environment variables: DISCORD_TOKEN, CLIENT_ID, GUILD_ID");
  process.exit(1);
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildMessageReactions, GatewayIntentBits.MessageContent],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction]
});

const commands = [
  new SlashCommandBuilder()
    .setName("ping")
    .setDescription("Check if Pokeland Helper Assistant is online"),
  new SlashCommandBuilder()
    .setName("ask")
    .setDescription("Ask the Pokeland AI assistant anything")
    .addStringOption(option => option.setName("question").setDescription("What would you like to ask?").setRequired(true).setMaxLength(1000)),
  new SlashCommandBuilder()
    .setName("events")
    .setDescription("Fetch upcoming events from the Pokeland Helper website"),
  new SlashCommandBuilder()
    .setName("timers")
    .setDescription("Show the next server-opening timers from Pokeland Helper"),
  new SlashCommandBuilder()
    .setName("serverroles")
    .setDescription("Post the Pokeland server and name-colour role picker")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder()
    .setName("help")
    .setDescription("Show Pokeland Helper bot commands and community links"),
  new SlashCommandBuilder()
    .setName("organize-tips")
    .setDescription("Create polished guide categories and copy posts from the configured tips forum")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder()
    .setName("knowledge-search")
    .setDescription("Search verified Pokeland guides and builds")
    .addStringOption(option => option.setName("query").setDescription("Pokémon, build, gear, team, event, or strategy").setRequired(true).setMaxLength(150))
    .addStringOption(option => option.setName("game").setDescription("Filter by game").addChoices(
      { name: "Pokeland Legends", value: "legends" },
      { name: "Pokeland World", value: "world" },
      { name: "Shared / Both", value: "shared" }
    )),
  new SlashCommandBuilder()
    .setName("review-chat-message")
    .setDescription("Review one specific message from an approved Pokeland chat channel")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption(option => option.setName("message_url").setDescription("Link to one message in General, Tips tricks game, or Guide channel").setRequired(true).setMaxLength(500)),
  new SlashCommandBuilder()
    .setName("knowledge-submit")
    .setDescription("Submit a Pokeland guide or build for admin review")
    .addStringOption(option => option.setName("game").setDescription("Which game is this for?").setRequired(true).addChoices(
      { name: "Pokeland Legends", value: "legends" },
      { name: "Pokeland World", value: "world" },
      { name: "Shared / Both", value: "shared" }
    ))
    .addStringOption(option => option.setName("category").setDescription("Example: Pokémon Build, Gear, Team, Strategy, Event").setRequired(true).setMaxLength(60))
    .addStringOption(option => option.setName("title").setDescription("Short guide title").setRequired(true).setMaxLength(180))
    .addStringOption(option => option.setName("details").setDescription("Explain the guide/build. Add relevant skills, gear, and conditions.").setRequired(true).setMaxLength(3500))
    .addStringOption(option => option.setName("source_url").setDescription("Link to the original post, guide, or video").setRequired(true).setMaxLength(500))
    .addStringOption(option => option.setName("version").setDescription("Game version/update, if known").setMaxLength(80))
    .addStringOption(option => option.setName("tags").setDescription("Comma-separated Pokémon or topic keywords").setMaxLength(200))
].map(command => command.toJSON());

const rest = new REST({ version: "10" }).setToken(token);
let scheduleCache = null;
let scheduleCacheAt = 0;

const AI_SYSTEM_PROMPT = [
  "You are Pokeland Helper, a friendly and genuinely useful gaming companion in a Discord community.",
  "Answer naturally and conversationally. Match the user's language and style, including Hinglish when they use it.",
  "Avoid repetitive templates, vary phrasing naturally, and answer the actual question directly.",
  "Prioritize Pokeland Legends / Pokeland World questions when relevant. Never invent game mechanics, rates, schedules, codes, or updates; clearly say when you are unsure.",
  "Keep normal replies concise (usually 2-5 lines), but explain more when the question needs it.",
  "For unrelated topics, answer briefly and helpfully; do not force every conversation back to the game.",
  "Do not claim to have performed actions, checked live data, or accessed private information unless the user supplied it.",
  "When verified knowledge entries are supplied, use them only when relevant, preserve game and version distinctions, and include their source URLs for factual game guidance."
].join(" ");

const aiConversations = new Map();
const aiCooldowns = new Map();
const AI_HISTORY_LIMIT = 12;
const AI_TIMEOUT_MS = 25000;

function getAiConversationKey(context) {
  return [context.guildId || "dm", context.channelId, context.userId].join(":");
}

function rememberAiMessage(key, role, content) {
  const history = aiConversations.get(key) || [];
  history.push({ role, content });
  while (history.length > AI_HISTORY_LIMIT) history.shift();
  aiConversations.set(key, history);
  if (aiConversations.size > 300) aiConversations.delete(aiConversations.keys().next().value);
}

async function requestGroq(messages) {
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + process.env.GROQ_API_KEY,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: process.env.GROQ_MODEL || "openai/gpt-oss-120b",
      messages: [{ role: "system", content: AI_SYSTEM_PROMPT }, ...messages],
      temperature: 0.8,
      max_completion_tokens: 600
    }),
    signal: AbortSignal.timeout(AI_TIMEOUT_MS)
  });
  if (!response.ok) throw new Error("Groq HTTP " + response.status);
  const data = await response.json();
  const answer = data.choices?.[0]?.message?.content?.trim();
  if (!answer) throw new Error("Groq returned an empty response");
  return answer;
}

async function requestGemini(messages) {
  const contents = messages.map(message => ({
    role: message.role === "assistant" ? "model" : "user",
    parts: [{ text: message.content }]
  }));
  const response = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/" +
      (process.env.GEMINI_MODEL || "gemini-2.5-flash") +
      ":generateContent?key=" + encodeURIComponent(process.env.GEMINI_API_KEY),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: AI_SYSTEM_PROMPT }] },
        contents,
        generationConfig: { temperature: 0.8, maxOutputTokens: 600 }
      }),
      signal: AbortSignal.timeout(AI_TIMEOUT_MS)
    }
  );
  if (!response.ok) throw new Error("Gemini HTTP " + response.status);
  const data = await response.json();
  const answer = data.candidates?.[0]?.content?.parts
    ?.map(part => part.text || "").join("").trim();
  if (!answer) throw new Error("Gemini returned an empty response");
  return answer;
}

async function generateAiReply(context, prompt) {
  const key = getAiConversationKey(context);
  const previous = aiConversations.get(key) || [];
  const matches = searchKnowledge(prompt, { game: inferGame(prompt), limit: 4 });
  const knowledgeContext = matches.length
    ? "\n\nVERIFIED POKELAND KNOWLEDGE (use only when relevant; preserve game/version distinctions):\n" + matches.map(item =>
        `[${item.game.toUpperCase()} | ${item.category} | ${item.title}] ${item.content} Source: ${item.sourceUrl}`
      ).join("\n\n")
    : "";
  const enhancedPrompt = (prompt.slice(0, 2000) + knowledgeContext).slice(0, 7000);
  const messages = [...previous, { role: "user", content: enhancedPrompt }];
  const providers = [];
  if (process.env.GROQ_API_KEY) providers.push(["Groq", requestGroq]);
  if (process.env.GEMINI_API_KEY) providers.push(["Gemini", requestGemini]);

  if (!providers.length) {
    return "AI abhi configure nahi hua hai. Server owner ko hosting secrets mein GROQ_API_KEY ya GEMINI_API_KEY add karni hogi.";
  }

  for (const [name, request] of providers) {
    try {
      const answer = await request(messages);
      rememberAiMessage(key, "user", prompt.slice(0, 2000));
      rememberAiMessage(key, "assistant", answer);
      console.log("AI reply served by " + name + ".");
      return answer.slice(0, 1900);
    } catch (error) {
      console.warn(name + " AI request failed:", error.message);
    }
  }
  return "AI services abhi busy hain ya rate limit par hain. Thodi der baad try karo.";
}

function checkAiCooldown(userId) {
  const now = Date.now();
  const last = aiCooldowns.get(userId) || 0;
  if (now - last < 4000) return false;
  aiCooldowns.set(userId, now);
  if (aiCooldowns.size > 1000) {
    for (const [id, time] of aiCooldowns) if (now - time > 60000) aiCooldowns.delete(id);
  }
  return true;
}


function hktParts(date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: HKT,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const result = {};
  for (const part of parts) if (part.type !== "literal") result[part.type] = Number(part.value);
  return result;
}

function formatHkt(date) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: HKT,
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(date) + " HKT";
}

function countdown(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return days > 0
    ? `${days}d ${hours}h ${minutes}m`
    : hours > 0
      ? `${hours}h ${minutes}m ${seconds}s`
      : `${minutes}m ${seconds}s`;
}

function parseDateUtcCall(html) {
  const match = html.match(/const\s+REF_TIME\s*=\s*Date\.UTC\(([^)]*)\)\s*;/);
  if (!match) throw new Error("The website's server timer reference was not found.");
  const args = match[1].split(",").map(value => Number(value.trim()));
  if (args.length < 3 || args.some(value => !Number.isFinite(value))) {
    throw new Error("The website's server timer reference could not be parsed.");
  }
  return Date.UTC(...args);
}

function parseWebsiteSchedule(html) {
  const eventBlock = html.match(/const\s+DAILY_EVENTS\s*=\s*\[([\s\S]*?)\]\s*;/);
  if (!eventBlock) throw new Error("The website's event schedule was not found.");

  const eventPattern = /\{\s*id:\s*'([^']+)'\s*,\s*name:\s*'([^']+)'\s*,\s*icon:\s*'([^']*)'\s*,\s*desc:\s*'([^']*)'\s*,\s*h:\s*(\d+)\s*,\s*m:\s*(\d+)\s*,\s*dur:\s*(\d+)\s*,\s*dow:\s*(null|\d+)\s*\}/g;
  const events = [];
  let match;
  while ((match = eventPattern.exec(eventBlock[1])) !== null) {
    events.push({
      id: match[1],
      name: match[2],
      icon: match[3] || "📅",
      description: match[4],
      hour: Number(match[5]),
      minute: Number(match[6]),
      durationMinutes: Number(match[7]),
      dayOfWeek: match[8] === "null" ? null : Number(match[8])
    });
  }
  if (events.length === 0) throw new Error("The website schedule format changed; no events could be read.");

  const serverMatch = html.match(/const\s+REF_SERVER\s*=\s*(\d+)\s*;/);
  if (!serverMatch) throw new Error("The website's server number was not found.");
  const referenceTime = parseDateUtcCall(html);

  return {
    events,
    referenceServer: Number(serverMatch[1]),
    referenceTime,
    sourceUrl: WEBSITE_URL,
    fetchedAt: Date.now()
  };
}

async function fetchWebsiteSchedule() {
  if (scheduleCache && Date.now() - scheduleCacheAt < CACHE_MS) return scheduleCache;

  const response = await fetch(WEBSITE_URL, {
    headers: { "User-Agent": "PokelandHelperDiscordBot/1.0 (+website schedule reader)" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    redirect: "follow"
  });
  if (!response.ok) throw new Error(`Website returned HTTP ${response.status}.`);
  const html = await response.text();
  const data = parseWebsiteSchedule(html);
  scheduleCache = data;
  scheduleCacheAt = Date.now();
  console.log(`Website schedule synced: ${data.events.length} events; server reference #${data.referenceServer}.`);
  return data;
}

function eventOccurrences(events, now, limit = 10) {
  const current = hktParts(now);
  const candidates = [];

  for (let offset = 0; offset <= 7; offset++) {
    const day = new Date(Date.UTC(current.year, current.month - 1, current.day + offset));
    const dow = day.getUTCDay();
    for (const event of events) {
      if (event.dayOfWeek !== null && event.dayOfWeek !== dow) continue;
      const start = Date.UTC(
        day.getUTCFullYear(),
        day.getUTCMonth(),
        day.getUTCDate(),
        event.hour - 8,
        event.minute,
        0,
        0
      );
      const end = start + event.durationMinutes * 60 * 1000;
      if (end <= now.getTime()) continue;
      candidates.push({ ...event, start, end, live: start <= now.getTime() });
    }
  }

  candidates.sort((a, b) => a.start - b.start);
  return candidates.slice(0, limit);
}


function getEventBanner(eventId) {
  const base = "https://raw.githubusercontent.com/vaghelavirpal90-cyber/pokeland-helper-bot/main/assets/";
  if (eventId === "vit1") return base + "grok_1792392647477.jpg";  // 12:00–14:00 Noon
  if (eventId === "vit2") return base + "grok_1792392650336.jpg";  // 18:00–20:00 Evening
  if (eventId === "vit3") return base + "grok_1792392653758.jpg";  // 21:00–22:00 Night
  if (eventId === "wb")   return base + "world-boss-banner.jpg";   // World Boss 20:00–20:30
  return null;
}

async function checkAutomaticReminders() {
  if (!reminderWebhook && !eventsChannelId) {
    console.warn("Set REMINDER_WEBHOOK_URL or EVENTS_CHANNEL_ID to enable automatic event reminders.");
    return;
  }
  try {
    const channel = reminderWebhook ? null : await client.channels.fetch(eventsChannelId);
    if (!reminderWebhook && (!channel || !channel.isTextBased() || !channel.isSendable())) {
      console.error("EVENTS_CHANNEL_ID is not a sendable text channel.");
      return;
    }
    const now = Date.now();
    const data = await fetchWebsiteSchedule();
    const upcoming = eventOccurrences(data.events, new Date(now), 50);
    for (const event of upcoming) {
      const remaining = event.start - now;
      if (remaining > REMINDER_LEAD_MS || remaining <= REMINDER_LEAD_MS - REMINDER_CHECK_MS) continue;
      const key = event.id + ":" + event.start;
      if (sentReminderKeys.has(key)) continue;

      const embed = new EmbedBuilder()
        .setColor(0xffa500)
        .setTitle(event.icon + " Reminder: " + event.name)
        .setDescription("Starts in **5 minutes**!\n🕒 " + formatHkt(new Date(event.start)) + "\n<t:" + Math.floor(event.start / 1000) + ":R>")
        .setURL(WEBSITE_URL)
        .setFooter({ text: "Pokeland Helper · Event reminder · HKT (UTC+8)" });

      // Vit Gift banners (time-based Pikachu images)
      const banner = getEventBanner(event.id);
      if (banner) embed.setImage(banner);

      if (reminderWebhook) {
        await reminderWebhook.send({ embeds: [embed] });
      } else {
        await channel.send({ embeds: [embed] });
      }
      sentReminderKeys.add(key);
      console.log("Automatic reminder sent: " + event.name);
    }
    for (const key of sentReminderKeys) {
      const timestamp = Number(key.split(":").pop());
      if (timestamp < now - 86400000) sentReminderKeys.delete(key);
    }
  } catch (error) {
    console.error("Automatic reminder check failed:", error.message);
  }
}

function nextServer(data, nowMs, offset = 0) {
  let target = data.referenceTime;
  let number = data.referenceServer;
  while (target <= nowMs) {
    target += WEEK_MS;
    number++;
  }
  target += offset * WEEK_MS;
  number += offset;
  return { number, target };
}

client.once("ready", async () => {
  console.log(`Online as ${client.user.tag}`);
  try {
    await rest.put(
      Routes.applicationGuildCommands(clientId, guildId),
      { body: commands }
    );
    console.log("Slash commands registered, including /serverroles.");
    console.log("Starting automatic event reminders (5 minutes before each event).");
    await checkAutomaticReminders();
    setInterval(checkAutomaticReminders, REMINDER_CHECK_MS);
  } catch (error) {
    console.error("Command registration failed:", error.message);
  }
});

client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand()) return;

  if (interaction.commandName === "ask") {
    const question = interaction.options.getString("question", true).trim();
    if (!question) {
      await interaction.reply({ content: "Please enter a question.", ephemeral: true });
      return;
    }
    if (!checkAiCooldown(interaction.user.id)) {
      await interaction.reply({ content: "Ek second 😄 Please wait a few seconds before asking again.", ephemeral: true });
      return;
    }
    await interaction.deferReply();
    const answer = await generateAiReply({
      guildId: interaction.guildId,
      channelId: interaction.channelId,
      userId: interaction.user.id
    }, question);
    await interaction.editReply(answer);
    return;
  }

  if (interaction.commandName === "serverroles") {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: "Only server managers can post the reaction-role panels.", ephemeral: true });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    try {
      const channel = await client.channels.fetch(serverRolesChannelId);
      if (!channel || !channel.isTextBased() || !channel.isSendable()) {
        return interaction.editReply("❌ I can't send to the role channel. Check channel ID and View Channel, Send Messages, Embed Links, and Add Reactions permissions.");
      }
      const serverEmojis = ["1️⃣","2️⃣","3️⃣","4️⃣","5️⃣","6️⃣","7️⃣","8️⃣","9️⃣","🔟","🇦","🇧","🇨","🇩","🇪","🇫","🇬","🇭"];
      const serverMessage = await channel.send({ embeds: [new EmbedBuilder()
        .setColor(0x42c5f5)
        .setTitle("🛰️ SERVER PLAYER ROLES")
        .setDescription("React with the matching number or letter below. Choosing another server replaces your previous Server Player role.")
        .setImage("https://raw.githubusercontent.com/vaghelavirpal90-cyber/pokeland-helper-bot/main/assets/1792341980627.png")
        .setFooter({ text: "Pokeland Helper • React to choose your server" })] });
      for (const emoji of serverEmojis) await serverMessage.react(emoji);

      const colours = [
        ["👑","Royal Gold",0xf1c40f],["🧊","Ice Blue",0x70d6ff],["💜","Amethyst",0x9b59b6],
        ["❤️","Crimson Red",0xe74c3c],["💚","Emerald Green",0x2ecc71],["🌸","Rose Pink",0xff69b4],
        ["🌊","Ocean Blue",0x168aad],["🔮","Neon Purple",0x8a2be2],["🌅","Sunset Orange",0xff7f27],
        ["⚪","Silver",0xbdc3c7],["🍃","Mint",0x98ff98],["🪻","Lavender",0xc8a2c8],
        ["♦️","Ruby",0xaa0000],["🔷","Sapphire",0x0f52ba],["⚡","Neon Green",0x39ff14],
        ["🤍","Pearl White",0xffffff],["🌌","Midnight Navy",0x191970],["🟤","Copper",0xb87333],
        ["🩵","Teal",0x008080],["🪸","Coral",0xff7f50]
      ];
      const colourMessage = await channel.send({ embeds: [new EmbedBuilder()
        .setColor(0x9b59b6)
        .setTitle("🎨 NAME COLOUR")
        .setDescription("React with one colour emoji below. Change it anytime; your server role stays the same.")
        .setImage("https://raw.githubusercontent.com/vaghelavirpal90-cyber/pokeland-helper-bot/main/assets/1792341741762.png")
        .setFooter({ text: "Pokeland Helper • React to choose your name colour" })] });
      for (const [emoji] of colours) await colourMessage.react(emoji);
      return interaction.editReply(`✅ Reaction role panels posted in <#${serverRolesChannelId}>.`);
    } catch (error) {
      console.error("/serverroles failed:", error.stack || error.message);
      return interaction.editReply("❌ Couldn't post the reaction panels. Check Console for the exact error and make sure the bot can send messages, embed links, and add reactions in the channel.");
    }
  }

  if (interaction.commandName === "help") {
    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle("🎮 Pokeland Helper Assistant")
      .setDescription("Your community toolkit — quick, clean, and easy to use.")
      .addFields(
        { name: "📅 /events", value: "See upcoming game events and live status.", inline: true },
        { name: "🛰️ /timers", value: "Check upcoming server opening timers.", inline: true },
        { name: "🤖 /ask", value: "Chat with the AI assistant.", inline: true },
        { name: "📚 /knowledge-search", value: "Search verified Pokeland guides and builds.", inline: true },
        { name: "🔎 /review-chat-message", value: "Admins can review one linked message from approved chat channels.", inline: true },
        { name: "📝 /knowledge-submit", value: "Submit a guide/build for admin review.", inline: true },
        { name: "🏓 /ping", value: "Check whether the bot is online.", inline: true },
        { name: "🎨 /serverroles", value: "Admins can post server and name-colour role panels.", inline: true },
        { name: "🌐 Pokeland Helper", value: WEBSITE_URL, inline: false }
      )
      .setFooter({ text: "Pokeland Helper • Built by players, for players" })
      .setTimestamp();
    await interaction.reply({ embeds: [embed], ephemeral: true });
    return;
  }

  if (interaction.commandName === "organize-tips") {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: "Only server managers can organize the forum.", ephemeral: true });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    try {
      const guild = interaction.guild;
      const source = await client.channels.fetch(tipsSourceForumId);
      if (!source || source.type !== ChannelType.GuildForum || source.guildId !== guild.id) {
        await interaction.editReply("Configured tips source is not a forum in this server. Check TIPS_SOURCE_FORUM_ID.");
        return;
      }
      const categoryName = "📚 POKELAND KNOWLEDGE HUB";
      let category = guild.channels.cache.find(ch => ch.type === ChannelType.GuildCategory && ch.name === categoryName);
      if (!category) category = await guild.channels.create({ name: categoryName, type: ChannelType.GuildCategory, reason: "Organize existing Pokeland tips without deleting originals" });

      const destinations = [
        { key: "guides", name: "📘・guides-strategy", title: "Guides & Strategy", description: "Beginner, early-game, mid-game and advanced strategies." },
        { key: "freebies", name: "💎・freebies-tricks", title: "Freebies & Tricks", description: "Free rewards, berry tips, ticket tricks and useful codes." },
        { key: "teams", name: "⚔️・pokemon-teams", title: "Pokémon Builds & Teams", description: "Pokémon builds, team compositions and flying teams." },
        { key: "tiers", name: "🏆・tier-lists-updates", title: "Tier Lists & Game Info", description: "Tier lists, ability/buff information and game updates." },
        { key: "videos", name: "🎬・videos-resources", title: "Videos & Resources", description: "Watch-this posts, tutorials and useful external resources." }
      ];
      const targets = {};
      for (const item of destinations) {
        let forum = guild.channels.cache.find(ch => ch.parentId === category.id && ch.name === item.name && ch.type === ChannelType.GuildForum);
        if (!forum) forum = await guild.channels.create({
          name: item.name,
          type: ChannelType.GuildForum,
          parent: category.id,
          topic: item.description,
          reason: "Create organized Pokeland guide forum"
        });
        targets[item.key] = forum;
      }

      const threads = [];
      const active = await source.threads.fetchActive();
      threads.push(...active.threads.values());
      let before;
      for (let page = 0; page < 10; page++) {
        const archived = await source.threads.fetchArchived({ type: "public", limit: 100, before });
        if (!archived.threads.size) break;
        threads.push(...archived.threads.values());
        const last = [...archived.threads.values()].at(-1);
        if (!archived.hasMore || !last) break;
        before = last.archiveTimestamp ? new Date(last.archiveTimestamp) : undefined;
        if (!before) break;
      }

      const unique = [...new Map(threads.map(thread => [thread.id, thread])).values()];
      let copied = 0, skipped = 0, failed = 0;
      const chooseTarget = text => {
        const s = text.toLowerCase();
        if (/youtube|youtu\.be|must watch|video|watch this|tutorial/.test(s)) return "videos";
        if (/berry|myst ticket|free|code|redeem|gift|trick|exploit/.test(s)) return "freebies";
        if (/tier list|p2w|f2p|buff info|ability|eons|latias|rank/.test(s)) return "tiers";
        if (/team|flying|build|pokemon|pokémon|rayquaza|lugia|zacian|arceus/.test(s)) return "teams";
        return "guides";
      };
      for (const thread of unique) {
        try {
          const starter = await thread.fetchStarterMessage().catch(() => null);
          const title = (thread.name || "Pokeland Tip").slice(0, 100);
          const body = starter?.content || "";
          const attachmentUrls = starter ? [...starter.attachments.values()].map(a => a.url) : [];
          const contentText = [body, ...attachmentUrls].join("\n");
          const key = chooseTarget(title + "\n" + contentText);
          const embed = new EmbedBuilder()
            .setColor(0x42c5f5)
            .setTitle(title)
            .setDescription((body || "*Original post had no text in its first message.*").slice(0, 4000))
            .setFooter({ text: "Moved copy • Original post kept in the old forum" });
          if (attachmentUrls.length) embed.addFields({ name: "📎 Original attachments", value: attachmentUrls.slice(0, 5).join("\n").slice(0, 1000) });
          embed.addFields({ name: "🔗 Original post", value: "https://discord.com/channels/" + guild.id + "/" + thread.id });
          await targets[key].threads.create({
            name: title,
            message: { embeds: [embed] },
            reason: "Copy existing Pokeland forum post into organized category"
          });
          copied++;
        } catch (err) {
          failed++;
          console.error("Could not copy forum post " + thread.id + ":", err.message);
        }
      }
      const summary = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle("📚 Pokeland Knowledge Hub created")
        .setDescription("Created the new category and guide forums. Existing posts were copied into the closest matching section; the original forum and posts were not deleted.")
        .addFields(
          { name: "Posts copied", value: String(copied), inline: true },
          { name: "Posts failed", value: String(failed), inline: true },
          { name: "Sections", value: destinations.map(x => x.title).join("\n"), inline: false }
        )
        .setFooter({ text: "Please review the sections; automatic topic matching may need manual adjustments." });
      await interaction.editReply({ embeds: [summary] });
    } catch (error) {
      console.error("/organize-tips failed:", error.stack || error.message);
      await interaction.editReply("Couldn't finish organizing the forum. Check that I have Manage Channels, View Channel, Read Message History, Send Messages, Embed Links, and Create Public Threads permissions. Originals were not deleted.");
    }
    return;
  }

  if (interaction.commandName === "review-chat-message") {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: "Only server managers can review chat messages.", ephemeral: true });
      return;
    }

    const messageUrl = interaction.options.getString("message_url", true).trim();
    const parsed = parseDiscordMessageUrl(messageUrl);
    if (!parsed || parsed.guildId !== interaction.guildId) {
      await interaction.reply({ content: "Please provide a valid message link from this server.", ephemeral: true });
      return;
    }

    await interaction.deferReply({ ephemeral: true });
    try {
      const channel = await client.channels.fetch(parsed.channelId);
      if (!channel || channel.guildId !== interaction.guildId || !isAllowedReviewChannel(channel.id, channel.name) || !channel.isTextBased() || !channel.messages) {
        await interaction.editReply("Only one specific message from the configured General, Tips tricks game, or Guide channel can be reviewed.");
        return;
      }

      const sourceMessage = await channel.messages.fetch(parsed.messageId);
      const content = (sourceMessage.content || "").trim();
      const attachmentLinks = [...sourceMessage.attachments.values()].map(item => item.url);
      if (!content && attachmentLinks.length === 0) {
        await interaction.editReply("That message has no readable text or attachments to review.");
        return;
      }

      const description = content
        ? content.slice(0, 3900)
        : "*(No text in the original message.)*";
      const embed = new EmbedBuilder()
        .setColor(0xf0ad4e)
        .setTitle("🔎 Single-message knowledge review")
        .setDescription(description)
        .addFields(
          { name: "Channel", value: `#${channel.name}`, inline: true },
          { name: "Author", value: sourceMessage.author.tag.slice(0, 200), inline: true },
          { name: "Posted", value: `<t:${Math.floor(sourceMessage.createdTimestamp / 1000)}:f>`, inline: true },
          { name: "Original message", value: `[Open source message](${sourceMessage.url})`, inline: false }
        )
        .setFooter({ text: "Review only • Not saved to the knowledge database or used for AI training" })
        .setTimestamp(sourceMessage.createdAt);

      if (attachmentLinks.length) {
        embed.addFields({ name: "Attachments", value: attachmentLinks.slice(0, 5).map(url => url.slice(0, 300)).join("\n").slice(0, 1000) });
      }
      await interaction.editReply({ embeds: [embed] });
    } catch (error) {
      console.error("/review-chat-message failed:", error.message);
      await interaction.editReply("I couldn't retrieve that message. Check that the bot can view the channel and read message history.");
    }
    return;
  }

  if (interaction.commandName === "knowledge-submit") {
    const game = interaction.options.getString("game", true);
    const category = interaction.options.getString("category", true).trim();
    const title = interaction.options.getString("title", true).trim();
    const details = interaction.options.getString("details", true).trim();
    const sourceUrl = interaction.options.getString("source_url", true).trim();
    const version = interaction.options.getString("version")?.trim() || "Not specified";
    const tags = (interaction.options.getString("tags") || "").split(",").map(tag => tag.trim()).filter(Boolean).slice(0, 12);

    let parsedSource;
    try {
      parsedSource = new URL(sourceUrl);
      if (!["http:", "https:"].includes(parsedSource.protocol)) throw new Error("Unsupported URL protocol");
    } catch {
      await interaction.reply({ content: "Please provide a valid public http:// or https:// source link.", ephemeral: true });
      return;
    }

    if (!knowledgeReviewChannelId) {
      await interaction.reply({ content: "Knowledge submissions are not configured yet. Ask the server owner to set KNOWLEDGE_REVIEW_CHANNEL_ID.", ephemeral: true });
      return;
    }

    await interaction.deferReply({ ephemeral: true });
    try {
      const reviewChannel = await client.channels.fetch(knowledgeReviewChannelId);
      if (!reviewChannel || reviewChannel.guildId !== interaction.guildId || !reviewChannel.isTextBased() || !reviewChannel.isSendable()) {
        await interaction.editReply("The configured knowledge review channel is unavailable or is not a sendable text channel in this server. Ask an admin to check KNOWLEDGE_REVIEW_CHANNEL_ID and bot permissions.");
        return;
      }

      const embed = new EmbedBuilder()
        .setColor(0xf0ad4e)
        .setTitle("🕓 Knowledge submission — Pending review")
        .setDescription(details.slice(0, 3500))
        .addFields(
          { name: "Game", value: game === "world" ? "Pokeland World" : game === "legends" ? "Pokeland Legends" : "Shared / Both", inline: true },
          { name: "Category", value: category, inline: true },
          { name: "Version", value: version, inline: true },
          { name: "Source", value: sourceUrl.slice(0, 1024), inline: false },
          { name: "Tags", value: tags.length ? tags.join(", ").slice(0, 500) : "None supplied", inline: false },
          { name: "Submitted by", value: `${interaction.user.tag} (ID: ${interaction.user.id})`, inline: false }
        )
        .setFooter({ text: "Not verified • This submission is not used by AI until an admin approves it." })
        .setTimestamp();

      await reviewChannel.send({
        content: `**New knowledge submission:** ${title}`,
        embeds: [embed],
        allowedMentions: { parse: [] }
      });
      await interaction.editReply("✅ Your guide was sent to the admin review queue. It will not appear in AI answers until it has been checked and approved.");
    } catch (error) {
      console.error("/knowledge-submit failed:", error.stack || error.message);
      await interaction.editReply("I couldn't send your submission to the review channel. Please tell an admin to check the bot's channel permissions.");
    }
    return;
  }

  if (interaction.commandName === "knowledge-search") {
    const query = interaction.options.getString("query", true).trim();
    const game = interaction.options.getString("game") || null;
    const results = searchKnowledge(query, { game, limit: 5 });
    if (!results.length) {
      await interaction.reply({ content: "No verified knowledge found. Try different keywords or check another game filter.", ephemeral: true });
      return;
    }
    const embed = new EmbedBuilder()
      .setColor(0x42c5f5)
      .setTitle("📚 Pokeland Knowledge Search")
      .setDescription(results.map((item, index) =>
        `**${index + 1}. ${item.title}**\n${item.game === "world" ? "Pokeland World" : item.game === "legends" ? "Pokeland Legends" : "Shared"} · ${item.category}${item.version ? " · " + item.version : ""}\n${item.content.slice(0, 700)}\n[Source](${item.sourceUrl})`
      ).join("\n\n").slice(0, 4000))
      .setFooter({ text: "Verified entries only · Check source/version before using" });
    await interaction.reply({ embeds: [embed], ephemeral: true });
    return;
  }

  if (interaction.commandName === "ping") {
    await interaction.reply("🏓 Pong! Pokeland Helper Assistant is online.");
    return;
  }

  if (interaction.commandName === "events") {
    await interaction.deferReply();
    try {
      const data = await fetchWebsiteSchedule();
      const now = new Date();
      const events = eventOccurrences(data.events, now, 10);
      const embed = new EmbedBuilder()
        .setColor(0xef6a2b)
        .setTitle("📅 Pokeland Helper — Upcoming Events")
        .setURL(WEBSITE_URL)
        .setDescription(events.length
          ? events.map(event => {
              const status = event.live
                ? `🟢 **LIVE** · ends ${countdown(event.end - now.getTime())}`
                : `⏳ Starts <t:${Math.floor(event.start / 1000)}:R>`;
              return `${event.icon} **${event.name}**\n${status}\n🕒 ${formatHkt(new Date(event.start))}`;
            }).join("\n\n")
          : "No upcoming events were found in the website schedule.")
        .setFooter({ text: "Times shown in Hong Kong time (HKT) · Source: Pokeland Helper website" })
        .setTimestamp(now);
      await interaction.editReply({ embeds: [embed] });
    } catch (error) {
      console.error("/events failed:", error.message);
      await interaction.editReply(
        `I couldn't read the live schedule from the website right now. Please try again shortly: ${WEBSITE_URL}`
      );
    }
    return;
  }

  if (interaction.commandName === "timers") {
    await interaction.deferReply();
    try {
      const data = await fetchWebsiteSchedule();
      const now = Date.now();
      const upcoming = Array.from({ length: 5 }, (_, index) => nextServer(data, now, index));
      const first = upcoming[0];
      const embed = new EmbedBuilder()
        .setColor(0x4fd69c)
        .setTitle("🛰️ Pokeland Helper — Server Timers")
        .setURL(WEBSITE_URL)
        .setDescription(
          `**Next server: #${first.number}**\nOpens ${formatHkt(new Date(first.target))}\n⏳ In ${countdown(first.target - now)} · <t:${Math.floor(first.target / 1000)}:R>\n\n**Upcoming openings**\n` +
          upcoming.map(server => `• **#${server.number}** — ${formatHkt(new Date(server.target))} · <t:${Math.floor(server.target / 1000)}:R>`).join("\n")
        )
        .setFooter({ text: "Uses the server reference published by Pokeland Helper · HKT (UTC+8)" })
        .setTimestamp(new Date());
      await interaction.editReply({ embeds: [embed] });
    } catch (error) {
      console.error("/timers failed:", error.message);
      await interaction.editReply(
        `I couldn't read the server timer from the website right now. Please try again shortly: ${WEBSITE_URL}`
      );
    }
  }
});

client.on("messageCreate", async message => {
  if (message.author.bot || !message.guild || !client.user || !message.mentions.has(client.user)) return;
  const prompt = message.content
    .replace(new RegExp("<@!?" + client.user.id + ">", "g"), "")
    .trim();
  if (!prompt) {
    await message.reply("Haan bolo 😄 Kya poochna hai?");
    return;
  }
  if (!checkAiCooldown(message.author.id)) {
    await message.reply("Ek second 😄 Please wait a few seconds before asking again.");
    return;
  }
  try {
    await message.channel.sendTyping();
    const answer = await generateAiReply({
      guildId: message.guildId,
      channelId: message.channelId,
      userId: message.author.id
    }, prompt);
    await message.reply({ content: answer, allowedMentions: { repliedUser: false } });
  } catch (error) {
    console.error("Mention AI reply failed:", error.message);
    await message.reply("AI reply abhi nahi aa paya. Thodi der baad try karo.");
  }
});

client.on("messageReactionAdd", async (reaction, user) => {
  if (user.bot) return;
  try {
    if (reaction.partial) await reaction.fetch();
    const message = reaction.message;
    if (!message.guild || message.channel.id !== serverRolesChannelId) return;
    const title = message.embeds?.[0]?.title || "";
    const emoji = reaction.emoji.name;
    const guild = message.guild;
    const member = await guild.members.fetch(user.id);

    if (title === "🛰️ SERVER PLAYER ROLES") {
      const serverEmojis = ["1️⃣","2️⃣","3️⃣","4️⃣","5️⃣","6️⃣","7️⃣","8️⃣","9️⃣","🔟","🇦","🇧","🇨","🇩","🇪","🇫","🇬","🇭"];
      const index = serverEmojis.indexOf(emoji);
      if (index < 0) return;
      const number = 1100 + index;
      const roleName = `S${number} • Server Player`;
      let role = guild.roles.cache.find(item => item.name === roleName);
      if (!role) role = await guild.roles.create({ name: roleName, color: 0x42c5f5, reason: "Reaction role selection" });
      const oldRoles = member.roles.cache.filter(item => /^S\d+ • Server Player$/.test(item.name));
      if (oldRoles.size) await member.roles.remove(oldRoles, "Member selected a different server");
      await member.roles.add(role, "Member selected server by reaction");
      await reaction.users.remove(user.id).catch(() => {});
      return;
    }

    if (title === "🎨 NAME COLOUR") {
      const colours = [
        ["👑","Royal Gold",0xf1c40f],["🧊","Ice Blue",0x70d6ff],["💜","Amethyst",0x9b59b6],
        ["❤️","Crimson Red",0xe74c3c],["💚","Emerald Green",0x2ecc71],["🌸","Rose Pink",0xff69b4],
        ["🌊","Ocean Blue",0x168aad],["🔮","Neon Purple",0x8a2be2],["🌅","Sunset Orange",0xff7f27],
        ["⚪","Silver",0xbdc3c7],["🍃","Mint",0x98ff98],["🪻","Lavender",0xc8a2c8],
        ["♦️","Ruby",0xaa0000],["🔷","Sapphire",0x0f52ba],["⚡","Neon Green",0x39ff14],
        ["🤍","Pearl White",0xffffff],["🌌","Midnight Navy",0x191970],["🟤","Copper",0xb87333],
        ["🩵","Teal",0x008080],["🪸","Coral",0xff7f50]
      ];
      const selected = colours.find(item => item[0] === emoji);
      if (!selected) return;
      const roleName = selected[1];
      let role = guild.roles.cache.find(item => item.name === roleName);
      if (!role) role = await guild.roles.create({ name: roleName, color: selected[2], reason: "Reaction colour role selection" });
      const colourNames = colours.map(item => item[1]);
      const oldRoles = member.roles.cache.filter(item => colourNames.includes(item.name) && item.id !== role.id);
      if (oldRoles.size) await member.roles.remove(oldRoles, "Member changed name colour");
      await member.roles.add(role, "Member selected name colour by reaction");
      await reaction.users.remove(user.id).catch(() => {});
    }
  } catch (error) {
    console.error("Reaction role assignment failed:", error.stack || error.message);
  }
});

function makeWelcomeEmbed(user, guild) {
  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setAuthor({
      name: "POKELAND HELPER  •  COMMUNITY",
      iconURL: client.user?.displayAvatarURL({ size: 128 })
    })
    .setTitle("✨ Welcome to the Pokeland Crew!")
    .setDescription(
      "Welcome " + user + " to **" + (guild?.name || "our community") + "**! 🎮\n\n" +
      "━━━━━━━━━━━━━━━━━━━━\n" +
      "⚔️ **YOUR ADVENTURE STARTS HERE**\n\n" +
      "📜 **Read the rules** to get started.\n" +
      "💡 **Share your knowledge** — builds, tips, tricks, and suggestions are always welcome.\n" +
      "📢 **Stay updated** with community announcements.\n" +
      "🌐 **[Open Pokeland Helper](" + WEBSITE_URL + ")** for event schedules and player tools.\n\n" +
      "Make friends, help other trainers, and enjoy the game. **Welcome aboard!** 💙"
    )
    .setThumbnail(client.user?.displayAvatarURL({ size: 256 }))
    .setFooter({ text: "POKELAND HELPER  •  Built by players, for players" })
    .setTimestamp();

  // Optional wide banner: set WELCOME_BANNER_URL to a publicly accessible direct image URL.
  if (welcomeBannerUrl) embed.setImage(welcomeBannerUrl);
  return embed;
}

client.on("guildMemberAdd", async member => {
  if (!welcomeWebhook && !welcomeChannelId) {
    console.warn("Set WELCOME_WEBHOOK_URL or WELCOME_CHANNEL_ID to enable automatic welcome messages.");
    return;
  }
  try {
    const payload = { content: member.toString(), embeds: [makeWelcomeEmbed(member.user, member.guild)] };
    if (welcomeWebhook) {
      await welcomeWebhook.send(payload);
    } else {
      const channel = await client.channels.fetch(welcomeChannelId);
      if (!channel || !channel.isTextBased() || !channel.isSendable()) {
        console.error("WELCOME_CHANNEL_ID is not a sendable text channel.");
        return;
      }
      await channel.send(payload);
    }
    console.log("Welcome message sent for " + member.user.tag);
  } catch (error) {
    console.error("Welcome message failed:", error.message);
  }
});

client.login(token).catch(error => {
  console.error("Discord login failed. Check DISCORD_TOKEN:", error.message);
  process.exit(1);
});
