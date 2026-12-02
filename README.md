# Pokeland Helper Assistant

A Discord bot for the Pokeland Helper community.

## Commands

- `/ping` — check whether the bot is online.
- `/ask` — chat with the AI assistant; you can also mention the bot in a server channel.
- `/events` — fetch the upcoming daily/weekly event schedule from the published Pokeland Helper website.
- `/timers` — fetch the website's server reference and calculate upcoming weekly server openings.
- `/help` — show a clean, private command guide and community link.
- `/organize-tips` — server managers can create a Pokeland Knowledge Hub and copy existing posts from a selected forum into topic-based forums. Original posts remain untouched.
- `/knowledge-search` — search verified Pokeland Legends, Pokeland World, and shared knowledge entries.
- `/knowledge-submit` — any server member can submit a guide/build to the configured admin review channel. Submissions remain pending and are not used by AI until verified and added to the database.
- `/review-chat-message` — server managers can review one specific linked message from the configured General, Tips tricks game, or Guide channel; it does not scan channel history, save the message, or add it to AI knowledge.
- `/serverroles` — admins can publish the server and name-colour reaction-role panels.
- Optional welcome message when a member joins (requires `WELCOME_CHANNEL_ID`).

## Hosting environment variables

Set these in your host's Environment Variables / Secrets section:

- `DISCORD_TOKEN` — bot token from Discord Developer Portal. Keep it secret.
- `CLIENT_ID` — Discord application ID.
- `GUILD_ID` — Discord server ID where commands should be registered.
- `WELCOME_CHANNEL_ID` — optional channel ID for welcome messages.
- `WELCOME_WEBHOOK_URL` — optional Discord webhook URL for automatic welcome messages; takes priority over `WELCOME_CHANNEL_ID`.
- `WELCOME_BANNER_URL` — optional public direct image URL for the welcome embed banner.
- `EVENTS_CHANNEL_ID` — optional channel ID for automatic event reminders (5 minutes before events).
- `REMINDER_WEBHOOK_URL` — optional Discord webhook URL for automatic event reminders; takes priority over `EVENTS_CHANNEL_ID`.
- `SERVER_ROLES_CHANNEL_ID` — optional channel ID for reaction-role panels.
- `POKELAND_WEBSITE_URL` — optional; defaults to `https://pokeland-helper-3sm.pages.dev/`.
- `KNOWLEDGE_REVIEW_CHANNEL_ID` — required to enable `/knowledge-submit`; ID of a private staff review channel in the same server. Give the bot View Channel, Send Messages, and Embed Links permissions there.
- `GROQ_API_KEY` — optional Groq API key; used as the primary AI provider.
- `GEMINI_API_KEY` — optional Google Gemini API key; used if Groq is unavailable or rate-limited.
- `GROQ_MODEL` / `GEMINI_MODEL` — optional model overrides; defaults are `openai/gpt-oss-120b` and `gemini-2.5-flash`.

## How website fetching works

The bot requests the published website when `/events` or `/timers` is used. It reads the site's published event schedule and server-opening reference from the page source and caches the parsed result for 60 seconds. If the page is unavailable or its data format changes, the command reports an error instead of inventing a schedule.

Times are shown in Hong Kong time (HKT, UTC+8), matching the website's server-time convention.

## Discord setup

1. In Discord Developer Portal, enable **Server Members Intent** only if you want welcome messages.
2. Enable the **Message Content Intent** in Discord Developer Portal (Bot → Privileged Gateway Intents) for `@Bot` replies.
3. Give the bot **View Channel** and **Send Messages** permissions in channels where you want it to respond.
4. Start the app using `npm start`.
5. In your server, try `/ping`, `/events`, `/timers`, and `/ask`.

Never commit your bot token to GitHub. Store it only as a secret/environment variable on your hosting provider.


## Verified knowledge database

The curated database lives in `data/knowledge.json`. Add entries only when you have permission to use the material and can preserve its source. Raw Discord messages collected by the separate GitHub Actions workflow are stored apart from this curated database and are not automatically treated as verified knowledge.

Each curated entry must include:
- `id`, `game` (`legends`, `world`, or `shared`), `category`, `title`, `content`
- `tags` (array), `sourceType`, `sourceUrl`, `status`
- For `verified` entries, `verifiedAt` in YYYY-MM-DD format

Use `unverified` or `needs-review` until a human has checked the details and source. Only verified entries appear in `/knowledge-search` and AI context.

Run `npm run chat-review:check` to test the single-message link validator. `/review-chat-message` requires the bot to have View Channel and Read Message History in the three approved channels. It fetches only the exact message URL supplied by an admin; it does not search or bulk-read chat history.

Run `npm run knowledge:check` to validate the database, or `npm run knowledge:search -- "Xerneas build"` to search it locally. The database is stored in Git so it persists between temporary GitHub Actions runs.


## Discord raw-data collector

The separate **Collect Discord Game Data** GitHub Actions workflow reads message history only from these three configured channels:
- General: `1556520409267183616`
- Tips tricks game: `1543303625994928219` (supports forum threads and archived public threads)
- Guide: `1546169052043546774`

Run it manually from **Actions → Collect Discord Game Data → Run workflow**. It stores source-linked raw messages and attachment URLs in `data/discord-collected-data.json`, then commits changes to the repository. It does not run `index.js`, send messages, reply to members, or modify the curated `data/knowledge.json` database. The collector requires the `DISCORD_TOKEN` and `GUILD_ID` Actions secrets, plus View Channel and Read Message History access to each configured channel. Message Content Intent must be enabled in the Discord Developer Portal.

The first run imports available channel history. Later manual runs fetch messages newer than the saved per-channel or per-thread cursor. Raw messages still require review before conversion into curated AI knowledge.
