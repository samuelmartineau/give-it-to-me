// Prints, for every query given, the closest wines with their scores and
// whether the search keeps them, to choose GITM_SEARCH_MIN_SCORE and check
// the « À éviter » guard. Needs the same GITM_* variables as the server.
// Usage: GITM_DB_FILE=… GITM_VERTEX_CREDENTIALS=… npm run search:probe --prefix server -- "poisson" "raclette"
import { getDB } from '../utils/db.js';
import { createEmbeddingProvider } from '../search/providers.js';
import { createVectorIndex, searchServices } from '../search/services.js';

const provider = createEmbeddingProvider(process.env);
if (!provider) {
  console.error('No embedding provider: set GITM_VERTEX_CREDENTIALS');
  process.exit(1);
}
const db = getDB({ filename: process.env.GITM_DB_FILE, showLogs: false });
const embeddings = await searchServices(db).getEmbeddings(provider.model);
const names = Object.fromEntries(
  (await db.allAsync('SELECT id, name FROM wines')).map((w) => [w.id, w.name]),
);
const dot = (a, b, offset = 0) =>
  a.reduce((total, value, i) => total + value * b[offset + i], 0);
const best = (query, vectors) => {
  let score = -Infinity;
  for (let o = 0; vectors && o < vectors.length; o += query.length) {
    score = Math.max(score, dot(query, vectors, o));
  }
  return score;
};
const fmt = (score) => (score === -Infinity ? '  -  ' : score.toFixed(3));

console.log(
  `${embeddings.length} wine(s) indexed with ${provider.model}, threshold ${provider.minScore}`,
);
for (const query of process.argv.slice(2)) {
  console.log(`--- ${query}   (wine | goes with | avoid)`);
  const vector = await provider.embed(query, 'query');
  const index = createVectorIndex();
  for (const { wineId, vector: v, goesWith, avoid } of embeddings) {
    index.set(wineId, v, { goesWith, avoid });
  }
  const kept = new Set(
    index
      .search(vector, { limit: 1000, minScore: provider.minScore })
      .map((result) => result.wineId),
  );
  embeddings
    .map((e) => ({
      ...e,
      wine: dot(vector, e.vector),
      goes: best(vector, e.goesWith),
      avoidScore: best(vector, e.avoid),
    }))
    .map((e) => ({ ...e, score: Math.max(e.wine, e.goes) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .forEach((e) =>
      console.log(
        `${kept.has(e.wineId) ? '✓' : '✗'} ${fmt(e.wine)} | ${fmt(e.goes)} | ${fmt(e.avoidScore)}  ${names[e.wineId]}`,
      ),
    );
}
db.close();
