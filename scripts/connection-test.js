const { Client, GatewayIntentBits, Events } = require("discord.js");

const token = process.env.DISCORD_TOKEN;
const guildId = process.env.GUILD_ID;

if (!token || !guildId) {
  console.error("Missing required secrets: DISCORD_TOKEN and GUILD_ID.");
  process.exit(1);
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

async function main() {
  const ready = new Promise((resolve, reject) => {
    client.once(Events.ClientReady, resolve);
    client.once(Events.Error, reject);
  });

  try {
    await client.login(token);

    const connectedClient = await Promise.race([
      ready,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("Discord connection timed out after 45 seconds.")), 45000)
      )
    ]);

    const guild = await connectedClient.guilds.fetch(guildId);
    await guild.fetch();

    console.log("DISCORD_CONNECTION_TEST=SUCCESS");
    console.log("Bot:", connectedClient.user.tag);
    console.log("Server access: confirmed");
    console.log("Server name:", guild.name);
    console.log("No messages were read or collected.");
  } finally {
    client.destroy();
  }
}

main().catch(error => {
  console.error("DISCORD_CONNECTION_TEST=FAILED");
  console.error(error.message);
  process.exitCode = 1;
});
