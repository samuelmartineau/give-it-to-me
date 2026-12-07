import logger from '../utils/logger.js';
import { queueServices, startWorker } from '../queue/queue.js';
import { createEmbeddingProvider } from './providers.js';
import {
  EMBEDDING_JOB,
  createSearcher,
  createVectorIndex,
  embeddingJobHandler,
  searchServices,
} from './services.js';

/**
 * Wires the semantic search: loads the stored vectors, queues the wines whose
 * vector is missing or stale, and processes them in the background.
 * Returns search = null when no embedding provider is configured.
 */
export async function setupSearch(
  db,
  env = process.env,
  { provider = createEmbeddingProvider(env) } = {},
) {
  const { enqueue } = queueServices(db);

  if (!provider) {
    logger.warn('Semantic search off (GITM_SEMANTIC_SEARCH=off)');
    return { search: null, onWineChanged: async () => {}, worker: null };
  }

  const services = searchServices(db);
  const index = createVectorIndex();
  for (const { wineId, vector } of await services.getEmbeddings(
    provider.model,
  )) {
    index.set(wineId, vector);
  }

  const worker = startWorker(
    db,
    { [EMBEDDING_JOB]: embeddingJobHandler(db, provider, index) },
    { delayMs: provider.delayMs },
  );

  const onWineChanged = async (wineId) => {
    await enqueue(EMBEDDING_JOB, { wineId });
    worker.kick();
  };

  const toEmbed = await services.getWineIdsToEmbed(provider.model);
  for (const wineId of toEmbed) {
    await enqueue(EMBEDDING_JOB, { wineId });
  }
  worker.kick();

  // Load the model now rather than on the first search.
  provider
    .embed('vin', 'query')
    .catch((error) =>
      logger.error(`Embedding model not ready: ${error.message}`),
    );

  logger.info(
    `🔎  Semantic search on (${provider.name}, ${provider.model}): ${index.size} wine(s) indexed, ${toEmbed.length} queued`,
  );

  return { search: createSearcher(provider, index), onWineChanged, worker };
}
