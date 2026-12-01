const fs = require("node:fs");
const path = require("node:path");

const DATA_PATH = path.join(__dirname, "..", "data", "knowledge.json");
const VALID_GAMES = new Set(["legends", "world", "shared"]);
const VALID_STATUSES = new Set(["verified", "unverified", "needs-review"]);

function loadKnowledge() {
  const raw = fs.readFileSync(DATA_PATH, "utf8");
  const entries = JSON.parse(raw);
  if (!Array.isArray(entries)) throw new Error("data/knowledge.json must contain an array.");
  for (const [index, entry] of entries.entries()) {
    const prefix = `Knowledge entry #${index + 1}`;
    if (!entry || typeof entry !== "object") throw new Error(prefix + " must be an object.");
    for (const field of ["id", "game", "category", "title", "content", "sourceType", "sourceUrl", "status"]) {
      if (typeof entry[field] !== "string" || !entry[field].trim()) {
        throw new Error(prefix + ` is missing required string field "${field}".`);
      }
    }
    if (!VALID_GAMES.has(entry.game)) throw new Error(prefix + " has an invalid game.");
    if (!VALID_STATUSES.has(entry.status)) throw new Error(prefix + " has an invalid status.");
    if (!Array.isArray(entry.tags) || entry.tags.some(tag => typeof tag !== "string")) {
      throw new Error(prefix + " tags must be an array of strings.");
    }
    let url;
    try { url = new URL(entry.sourceUrl); } catch { throw new Error(prefix + " has an invalid sourceUrl."); }
    if (!["http:", "https:"].includes(url.protocol)) throw new Error(prefix + " sourceUrl must use HTTP or HTTPS.");
    if (entry.status === "verified" && (!entry.verifiedAt || !/^\d{4}-\d{2}-\d{2}/.test(entry.verifiedAt))) {
      throw new Error(prefix + " must have verifiedAt (YYYY-MM-DD...) when status is verified.");
    }
  }
  return entries;
}

function normalize(value) {
  return String(value || "").toLowerCase().normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\\p{L}\\p{N}]+/gu, " ")
    .trim();
}

function inferGame(query) {
  const text = normalize(query);
  const world = /(^| )(world|pokeland world|pkldwrld)( |$)/.test(text);
  const legends = /(^| )(legends|pokeland legends|pk legends)( |$)/.test(text);
  if (world && !legends) return "world";
  if (legends && !world) return "legends";
  return null;
}

function searchKnowledge(query, options = {}) {
  const tokens = normalize(query).split(/\s+/).filter(token => token.length > 1);
  if (!tokens.length) return [];
  const requestedGame = options.game || null;
  if (requestedGame && !VALID_GAMES.has(requestedGame)) throw new Error("Invalid game filter.");
  const limit = Math.max(1, Math.min(Number(options.limit) || 5, 10));
  const entries = loadKnowledge().filter(entry => {
    if (entry.status !== "verified") return false;
    if (requestedGame === "legends") return entry.game === "legends" || entry.game === "shared";
    if (requestedGame === "world") return entry.game === "world" || entry.game === "shared";
    if (requestedGame === "shared") return entry.game === "shared";
    return true;
  });
  return entries.map(entry => {
    const title = normalize(entry.title);
    const category = normalize(entry.category);
    const tags = normalize(entry.tags.join(" "));
    const content = normalize(entry.content);
    let score = 0;
    for (const token of tokens) {
      if (title.includes(token)) score += 8;
      if (tags.includes(token)) score += 6;
      if (category.includes(token)) score += 4;
      if (content.includes(token)) score += 1;
    }
    return { entry, score };
  }).filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score || String(b.entry.verifiedAt).localeCompare(String(a.entry.verifiedAt)))
    .slice(0, limit)
    .map(item => item.entry);
}

module.exports = { loadKnowledge, searchKnowledge, inferGame };
