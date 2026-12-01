const { searchKnowledge } = require("../src/knowledge");

const query = process.argv.slice(2).join(" ").trim();
if (!query) {
  console.error('Usage: npm run knowledge:search -- "Xerneas build"');
  process.exit(1);
}

const results = searchKnowledge(query, { limit: 10 });
if (!results.length) {
  console.log("No verified knowledge matched that search.");
  process.exit(0);
}

for (const item of results) {
  console.log(`[${item.game}] ${item.title} — ${item.category}`);
  console.log(item.content);
  console.log(`Source: ${item.sourceUrl}`);
  console.log("");
}
