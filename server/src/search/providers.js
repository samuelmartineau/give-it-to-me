import { loadServiceAccount } from '../pairing/vertex.js';

// Turns texts into normalised vectors with Google's embedding model through
// Vertex AI, with the same service account as the food pairing. `kind` tells
// a stored wine description ("passage") from a user's search ("query"): the
// model encodes them differently.

export const DEFAULT_EMBEDDING_MODEL = 'gemini-embedding-001';
// Embedding models are served by regional endpoints.
export const DEFAULT_EMBEDDING_LOCATION = 'europe-west1';
const DIMENSIONS = 768;

// Cosine similarity under which a wine is not shown as related.
// GITM_SEARCH_MIN_SCORE overrides it (see `npm run search:probe`).
export const DEFAULT_MIN_SCORE = 0.6;

export const normalizeVector = (values) => {
  const vector = Float32Array.from(values);
  let norm = 0;
  for (const value of vector) norm += value * value;
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < vector.length; i++) vector[i] /= norm;
  return vector;
};

export function vertexEmbeddingUrl({ project, location, model }) {
  const host =
    location === 'global'
      ? 'aiplatform.googleapis.com'
      : `${location}-aiplatform.googleapis.com`;
  return `https://${host}/v1/projects/${project}/locations/${location}/publishers/google/models/${model}:predict`;
}

export function vertexEmbeddingProvider({
  keyFile,
  project,
  location = DEFAULT_EMBEDDING_LOCATION,
  model = DEFAULT_EMBEDDING_MODEL,
  minScore = DEFAULT_MIN_SCORE,
  fetchImpl = fetch,
  loadAccount = loadServiceAccount,
}) {
  let account = null;
  const getAccount = async () => {
    account ??= await loadAccount(keyFile);
    return account;
  };

  return {
    name: 'vertex',
    model,
    minScore,
    // Pause between two embedding jobs, to stay well under the quota.
    delayMs: 500,
    async embed(text, kind = 'passage') {
      const { client, projectId } = await getAccount();
      // The JWT client caches the access token and refreshes it when needed.
      const { token } = await client.getAccessToken();
      const response = await fetchImpl(
        vertexEmbeddingUrl({ project: project || projectId, location, model }),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            instances: [
              {
                content: text,
                task_type:
                  kind === 'query' ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT',
              },
            ],
            parameters: {
              outputDimensionality: DIMENSIONS,
              autoTruncate: true,
            },
          }),
        },
      );
      if (!response.ok) {
        const body = await response.text();
        throw new Error(
          `Vertex embeddings ${response.status}: ${body.slice(0, 500)}`,
        );
      }
      const data = await response.json();
      const values = data?.predictions?.[0]?.embeddings?.values;
      if (!values?.length) {
        throw new Error(
          `Vertex embeddings returned no vector: ${JSON.stringify(data).slice(0, 500)}`,
        );
      }
      // Vectors shorter than the model's full size are not normalised.
      return normalizeVector(values);
    },
  };
}

/**
 * Semantic search needs the Vertex service account (GITM_VERTEX_CREDENTIALS)
 * and is off without it, or with GITM_SEMANTIC_SEARCH=off. The text search
 * works either way.
 */
export function createEmbeddingProvider(env = process.env) {
  if (env.GITM_SEMANTIC_SEARCH === 'off' || !env.GITM_VERTEX_CREDENTIALS) {
    return null;
  }
  return vertexEmbeddingProvider({
    keyFile: env.GITM_VERTEX_CREDENTIALS,
    project: env.GITM_VERTEX_PROJECT || undefined,
    location: env.GITM_EMBEDDING_LOCATION || undefined,
    model: env.GITM_EMBEDDING_MODEL || undefined,
    minScore: env.GITM_SEARCH_MIN_SCORE
      ? Number(env.GITM_SEARCH_MIN_SCORE)
      : undefined,
  });
}
