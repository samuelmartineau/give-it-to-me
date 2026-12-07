import os from 'os';
import path from 'path';

// The embedding model runs inside the server process, on the CPU: no
// external service. It turns texts into normalised vectors; `kind` tells a
// stored wine description ("passage") from a user's search ("query").

export const DEFAULT_LOCAL_MODEL = 'Xenova/multilingual-e5-small';

// Cosine similarity under which a wine is not shown as related. e5 scores
// sit high (unrelated texts are often around 0.75), GITM_SEARCH_MIN_SCORE
// overrides it.
export const DEFAULT_MIN_SCORE = 0.8;

/**
 * multilingual-e5-small through transformers.js (ONNX runtime). About 120 MB
 * of quantised model, downloaded once into cacheDir on first use, and
 * 200-300 MB of RAM once loaded. The model loads lazily.
 */
export function localEmbeddingProvider({
  model = DEFAULT_LOCAL_MODEL,
  cacheDir = path.join(os.homedir(), '.cache', 'gitm-models'),
  minScore = DEFAULT_MIN_SCORE,
  loadTransformers = () => import('@huggingface/transformers'),
} = {}) {
  let extractor = null;
  const getExtractor = () => {
    extractor ??= (async () => {
      const transformers = await loadTransformers();
      transformers.env.cacheDir = cacheDir;
      return transformers.pipeline('feature-extraction', model, {
        dtype: 'q8',
      });
    })().catch((error) => {
      // Let a later call try again (network down during the download…).
      extractor = null;
      throw error;
    });
    return extractor;
  };

  return {
    name: 'local',
    model,
    minScore,
    // No rate limit: jobs can follow each other quickly.
    delayMs: 50,
    async embed(text, kind = 'passage') {
      const run = await getExtractor();
      // e5 models expect these prefixes.
      const prefix = kind === 'query' ? 'query' : 'passage';
      const output = await run(`${prefix}: ${text}`, {
        pooling: 'mean',
        normalize: true,
      });
      return Float32Array.from(output.data);
    },
  };
}

/**
 * Semantic search is on unless GITM_SEMANTIC_SEARCH=off.
 */
export function createEmbeddingProvider(env = process.env) {
  if (env.GITM_SEMANTIC_SEARCH === 'off') {
    return null;
  }
  return localEmbeddingProvider({
    model: env.GITM_EMBEDDING_MODEL || undefined,
    cacheDir: env.GITM_EMBEDDING_CACHE_DIR || undefined,
    minScore: env.GITM_SEARCH_MIN_SCORE
      ? Number(env.GITM_SEARCH_MIN_SCORE)
      : undefined,
  });
}
