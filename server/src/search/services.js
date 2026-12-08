import crypto from 'crypto';
import config from '../../../config/index.js';

const { WINE_TYPES, WINE_CATEGORIES } = config.wineTypes;

export const EMBEDDING_JOB = 'wine.embedding';

const parsePairing = (value) => {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

/**
 * The text that represents a wine in the semantic search: what it is, and
 * what it goes with, from its food pairing when there is one.
 */
export function buildEmbeddingText(wine) {
  const pairing = parsePairing(wine.pairing);
  const category =
    wine.wineCategory && wine.wineCategory !== 'REGULAR'
      ? WINE_CATEGORIES[wine.wineCategory]?.label || wine.wineCategory
      : null;
  const lines = [
    [
      wine.name,
      wine.appellation,
      `vin ${WINE_TYPES[wine.wineType]?.label || wine.wineType || ''}`.trim(),
      category,
      wine.year,
    ]
      .filter(Boolean)
      .join(', '),
    pairing?.summary,
    pairing?.dishes?.length && `Accords : ${pairing.dishes.join(', ')}`,
    pairing?.cheeses?.length && `Fromages : ${pairing.cheeses.join(', ')}`,
  ];
  return lines.filter(Boolean).join('\n');
}

// What a wine should not be served with, one text per item, each embedded on
// its own: a search close to one of them must not propose the wine
// ("crustacés" for a wine to avoid with seafood). One vector for the whole
// list would be watered down by its unrelated items.
export function buildAvoidTexts(wine) {
  const avoid = parsePairing(wine.pairing)?.avoid ?? [];
  return avoid
    .filter((item) => typeof item === 'string' && item.trim())
    .map((item) => `À éviter avec : ${item}`);
}

// Hash of everything embedded for a wine: when it changes, all its vectors
// are computed again. The version tag forces it after a change of method.
const hashWine = (model, wine) =>
  hashText(
    model,
    [buildEmbeddingText(wine), ...buildAvoidTexts(wine), 'avoid-items'].join(
      '\n',
    ),
  );

export const hashText = (model, text) =>
  crypto.createHash('sha256').update(`${model}\n${text}`).digest('hex');

const toBlob = (vector) =>
  Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength);

const fromBlob = (blob) =>
  new Float32Array(
    blob.buffer.slice(blob.byteOffset, blob.byteOffset + blob.byteLength),
  );

const WINE_SELECT = `SELECT w.id, w.name, w.year, w.wineType, w.wineCategory,
  wf.name AS appellation, p.data AS pairing
  FROM wines AS w
  LEFT JOIN wineFamilies AS wf ON wf.id = w.wineFamily
  LEFT JOIN winePairings AS p ON p.wineId = w.id`;

const getWineForEmbedding = (db) => (wineId) =>
  db.getAsync(`${WINE_SELECT} WHERE w.id = $id`, { $id: wineId });

const getStoredHash = (db) => async (wineId) => {
  const row = await db.getAsync(
    'SELECT textHash FROM wineEmbeddings WHERE wineId = $id',
    { $id: wineId },
  );
  return row?.textHash;
};

// vector: the vectors of all the items to avoid, one after the other.
const saveAvoidEmbedding = (db) => (wineId, model, vector) =>
  vector
    ? db.runAsync(
        `INSERT INTO wineAvoidEmbeddings (wineId, model, vector)
         VALUES ($wineId, $model, $vector)
         ON CONFLICT(wineId) DO UPDATE SET
           model = excluded.model,
           vector = excluded.vector`,
        { $wineId: wineId, $model: model, $vector: toBlob(vector) },
      )
    : db.runAsync('DELETE FROM wineAvoidEmbeddings WHERE wineId = $wineId', {
        $wineId: wineId,
      });

const saveEmbedding = (db) => (wineId, model, textHash, vector) =>
  db.runAsync(
    `INSERT INTO wineEmbeddings (wineId, model, textHash, vector)
     VALUES ($wineId, $model, $textHash, $vector)
     ON CONFLICT(wineId) DO UPDATE SET
       model = excluded.model,
       textHash = excluded.textHash,
       vector = excluded.vector,
       updatedAt = CURRENT_TIMESTAMP`,
    {
      $wineId: wineId,
      $model: model,
      $textHash: textHash,
      $vector: toBlob(vector),
    },
  );

// Vectors computed with the given model, to fill the in-memory index.
const getEmbeddings = (db) => async (model) => {
  const rows = await db.allAsync(
    `SELECT e.wineId, e.vector, a.vector AS avoidVector
     FROM wineEmbeddings AS e
     LEFT JOIN wineAvoidEmbeddings AS a
       ON a.wineId = e.wineId AND a.model = e.model
     WHERE e.model = $model`,
    { $model: model },
  );
  return rows.map((row) => ({
    wineId: row.wineId,
    vector: fromBlob(row.vector),
    avoidVector: row.avoidVector ? fromBlob(row.avoidVector) : null,
  }));
};

// Wines in stock whose vector is missing or out of date (new pairing, other
// model…).
const getWineIdsToEmbed = (db) => async (model) => {
  const rows = await db.allAsync(
    `SELECT w.*, e.textHash FROM (${WINE_SELECT} WHERE w.bottlesCount > 0) AS w
     LEFT JOIN wineEmbeddings AS e ON e.wineId = w.id
     ORDER BY w.id`,
  );
  return rows
    .filter((row) => row.textHash !== hashWine(model, row))
    .map((row) => row.id);
};

export const searchServices = (db) => ({
  getWineForEmbedding: getWineForEmbedding(db),
  getStoredHash: getStoredHash(db),
  saveEmbedding: saveEmbedding(db),
  saveAvoidEmbedding: saveAvoidEmbedding(db),
  getEmbeddings: getEmbeddings(db),
  getWineIdsToEmbed: getWineIdsToEmbed(db),
});

/**
 * All the vectors in memory: a few hundred wines take a few hundred KB, and
 * comparing them all takes well under a millisecond. No vector database.
 */
// A wine is also left out when an item to avoid scores almost as well as
// the wine itself.
const AVOID_MARGIN = 0.02;

export function createVectorIndex() {
  const vectors = new Map();
  // Per wine, the vectors of its items to avoid, one after the other.
  const avoidVectors = new Map();
  const dot = (a, b, offset = 0) => {
    let score = 0;
    for (let i = 0; i < a.length; i++) score += a[i] * b[offset + i];
    return score;
  };
  // Similarity of the query with the closest item to avoid.
  const avoidScore = (query, avoid) => {
    if (!avoid || avoid.length % query.length) return -Infinity;
    let best = -Infinity;
    for (let offset = 0; offset < avoid.length; offset += query.length) {
      best = Math.max(best, dot(query, avoid, offset));
    }
    return best;
  };
  return {
    set: (wineId, vector, avoidVector = null) => {
      vectors.set(wineId, vector);
      if (avoidVector) avoidVectors.set(wineId, avoidVector);
      else avoidVectors.delete(wineId);
    },
    get size() {
      return vectors.size;
    },
    // A wine is left out when the query is (almost) as close to something it
    // should not be served with as to the wine itself.
    search(query, { limit = 10, minScore = 0 } = {}) {
      const results = [];
      for (const [wineId, vector] of vectors) {
        if (vector.length !== query.length) continue;
        const score = dot(query, vector);
        if (score < minScore) continue;
        if (
          avoidScore(query, avoidVectors.get(wineId)) >=
          score - AVOID_MARGIN
        ) {
          continue;
        }
        results.push({ wineId, score });
      }
      return results.sort((a, b) => b.score - a.score).slice(0, limit);
    },
  };
}

/**
 * Job handler: computes the vector of a wine when its text changed.
 */
export const embeddingJobHandler =
  (db, provider, index) =>
  async ({ wineId }) => {
    const services = searchServices(db);
    const wine = await services.getWineForEmbedding(wineId);
    if (!wine) return;
    const textHash = hashWine(provider.model, wine);
    if ((await services.getStoredHash(wineId)) === textHash) return;
    const vector = await provider.embed(buildEmbeddingText(wine), 'passage');
    const avoidParts = [];
    for (const avoidText of buildAvoidTexts(wine)) {
      avoidParts.push(await provider.embed(avoidText, 'passage'));
    }
    const avoidVector = avoidParts.length
      ? Float32Array.from(avoidParts.flatMap((part) => Array.from(part)))
      : null;
    await services.saveAvoidEmbedding(wineId, provider.model, avoidVector);
    await services.saveEmbedding(wineId, provider.model, textHash, vector);
    index.set(wineId, vector, avoidVector);
  };

/**
 * Embeds the user's query (with a small cache: the same search is often typed
 * again) and returns the closest wines.
 */
export function createSearcher(provider, index, { cacheSize = 100 } = {}) {
  const cache = new Map();
  const embedQuery = async (query) => {
    const key = query.trim().toLowerCase();
    if (cache.has(key)) {
      const vector = cache.get(key);
      cache.delete(key);
      cache.set(key, vector);
      return vector;
    }
    const vector = await provider.embed(query, 'query');
    cache.set(key, vector);
    if (cache.size > cacheSize) {
      cache.delete(cache.keys().next().value);
    }
    return vector;
  };

  return async (query, { limit = 12 } = {}) => {
    const vector = await embedQuery(query);
    return index.search(vector, { limit, minScore: provider.minScore });
  };
}
