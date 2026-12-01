const assert = require("node:assert/strict");
const { loadKnowledge, searchKnowledge, inferGame } = require("../src/knowledge");

assert.ok(Array.isArray(loadKnowledge()), "knowledge database should load as an array");
assert.equal(inferGame("Pokeland World Xerneas build"), "world");
assert.equal(inferGame("Pokeland Legends Rayquaza build"), "legends");
assert.equal(inferGame("Xerneas build"), null);
assert.deepEqual(searchKnowledge("test query"), [], "empty database should return no results");
console.log("Knowledge system checks passed.");
