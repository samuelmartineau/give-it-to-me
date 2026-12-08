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

// The pairing's items, one text each, each embedded on its own (one vector
// for a whole list would be watered down by its unrelated items):
// - what the wine goes with (dishes and cheeses);
// - what it should not be served with: a search close to one of them must
//   not propose the wine ("crustacés" for a red to avoid with seafood),
//   unless something it goes with is even closer.
export function buildPairingTexts(wine) {
  const pairing = parsePairing(wine.pairing);
  const clean = (items) =>
    (items ?? []).filter((item) => typeof item === 'string' && item.trim());
  return {
    goesWith: [...clean(pairing?.dishes), ...clean(pairing?.cheeses)].map(
      (item) => `Se marie avec : ${item}`,
    ),
    avoid: clean(pairing?.avoid).map((item) => `À éviter avec : ${item}`),
  };
}

// Hash of everything embedded for a wine: when it changes, all its vectors
// are computed again. The version tag forces it after a change of method.
const hashWine = (model, wine) => {
  const { goesWith, avoid } = buildPairingTexts(wine);
  return hashText(
    model,
    [buildEmbeddingText(wine), ...goesWith, '--', ...avoid, 'items-v2'].join(
      '\n',
    ),
  );
};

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

// vectors: the vectors of all the items of a kind ('goesWith' or 'avoid'),
// one after the other, or null when there is none.
const saveItemEmbeddings = (db) => async (wineId, model, kind, vectors) => {
  await db.runAsync(
    'DELETE FROM wineItemEmbeddings WHERE wineId = $wineId AND kind = $kind',
    { $wineId: wineId, $kind: kind },
  );
  if (vectors) {
    await db.runAsync(
      `INSERT INTO wineItemEmbeddings (wineId, kind, model, vectors)
       VALUES ($wineId, $kind, $model, $vectors)`,
      {
        $wineId: wineId,
        $kind: kind,
        $model: model,
        $vectors: toBlob(vectors),
      },
    );
  }
};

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
    `SELECT e.wineId, e.vector, g.vectors AS goesWith, a.vectors AS avoid
     FROM wineEmbeddings AS e
     LEFT JOIN wineItemEmbeddings AS g
       ON g.wineId = e.wineId AND g.kind = 'goesWith' AND g.model = e.model
     LEFT JOIN wineItemEmbeddings AS a
       ON a.wineId = e.wineId AND a.kind = 'avoid' AND a.model = e.model
     WHERE e.model = $model`,
    { $model: model },
  );
  return rows.map((row) => ({
    wineId: row.wineId,
    vector: fromBlob(row.vector),
    goesWith: row.goesWith ? fromBlob(row.goesWith) : null,
    avoid: row.avoid ? fromBlob(row.avoid) : null,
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
  saveItemEmbeddings: saveItemEmbeddings(db),
  getEmbeddings: getEmbeddings(db),
  getWineIdsToEmbed: getWineIdsToEmbed(db),
});

/**
 * All the vectors in memory: a few hundred wines take a few MB, and
 * comparing them all takes a few milliseconds. No vector database.
 */
export function createVectorIndex() {
  const wines = new Map();
  const dot = (a, b, offset = 0) => {
    let score = 0;
    for (let i = 0; i < a.length; i++) score += a[i] * b[offset + i];
    return score;
  };
  // Similarity of the query with the closest of several vectors stored one
  // after the other.
  const bestScore = (query, vectors) => {
    if (!vectors || vectors.length % query.length) return -Infinity;
    let best = -Infinity;
    for (let offset = 0; offset < vectors.length; offset += query.length) {
      best = Math.max(best, dot(query, vectors, offset));
    }
    return best;
  };
  return {
    set: (wineId, vector, { goesWith = null, avoid = null } = {}) =>
      wines.set(wineId, { vector, goesWith, avoid }),
    get size() {
      return wines.size;
    },
    // A wine's score is its best match: the wine as a whole, or one of the
    // dishes and cheeses it goes with. Whole-wine scores barely differ from
    // one wine to another (0.57 to 0.65 for "poisson"); the pairing items
    // are what tells them apart.
    // A wine is left out when something it should not be served with is
    // closer to the query than that: "crustacés" drops a red to avoid with
    // seafood, but "poisson" keeps a white for grilled fish even if smoked
    // fish is on its list to avoid.
    // Only the wines within `window` of the best one are kept, so that a
    // clear match is not drowned in wines that are merely as close as usual.
    search(query, { limit = 10, minScore = 0, window = Infinity } = {}) {
      const results = [];
      for (const [wineId, { vector, goesWith, avoid }] of wines) {
        if (vector.length !== query.length) continue;
        const score = Math.max(dot(query, vector), bestScore(query, goesWith));
        if (score < minScore) continue;
        if (bestScore(query, avoid) > score) continue;
        results.push({ wineId, score });
      }
      results.sort((a, b) => b.score - a.score);
      const floor = results.length ? results[0].score - window : 0;
      return results.filter(({ score }) => score >= floor).slice(0, limit);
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
    const { goesWith, avoid } = buildPairingTexts(wine);
    const embedAll = async (texts) => {
      const parts = [];
      for (const text of texts) {
        parts.push(await provider.embed(text, 'passage'));
      }
      return parts.length
        ? Float32Array.from(parts.flatMap((part) => Array.from(part)))
        : null;
    };
    const items = {
      goesWith: await embedAll(goesWith),
      avoid: await embedAll(avoid),
    };
    for (const kind of ['goesWith', 'avoid']) {
      await services.saveItemEmbeddings(
        wineId,
        provider.model,
        kind,
        items[kind],
      );
    }
    await services.saveEmbedding(wineId, provider.model, textHash, vector);
    index.set(wineId, vector, items);
  };

/**
 * Embeds the user's query (with a small cache: the same search is often typed
 * again) and returns the closest wines.
 */
// Results more than this below the best one are not shown.
const SCORE_WINDOW = 0.04;

export function createSearcher(
  provider,
  index,
  { cacheSize = 100, window = SCORE_WINDOW } = {},
) {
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
    return index.search(vector, {
      limit,
      minScore: provider.minScore,
      window,
    });
  };
}
