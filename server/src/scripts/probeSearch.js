// Prints the semantic scores of every query given, without threshold, to
// choose GITM_SEARCH_MIN_SCORE. Needs the same GITM_* variables as the server.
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
const index = createVectorIndex();
for (const { wineId, vector, avoidVector } of await searchServices(
  db,
).getEmbeddings(provider.model)) {
  index.set(wineId, vector, avoidVector);
}
const names = Object.fromEntries(
  (await db.allAsync('SELECT id, name FROM wines')).map((w) => [w.id, w.name]),
);
console.log(
  `${index.size} wine(s) indexed with ${provider.model}, threshold ${provider.minScore}`,
);
for (const query of process.argv.slice(2)) {
  console.log(`--- ${query}`);
  const vector = await provider.embed(query, 'query');
  for (const { wineId, score } of index.search(vector, { limit: 10 })) {
    const mark = score >= provider.minScore ? '✓' : ' ';
    console.log(`${mark} ${score.toFixed(3)} ${names[wineId]}`);
  }
}
db.close();
