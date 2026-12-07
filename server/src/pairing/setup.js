import logger from '../utils/logger.js';
import { queueServices, startWorker } from '../queue/queue.js';
import { geminiProvider } from './gemini.js';
import { vertexProvider } from './vertex.js';
import { PAIRING_JOB, pairingJobHandler } from './services.js';

// Vertex AI when its credentials are set, the Gemini API key otherwise.
export function createProvider(env = process.env) {
  const model = env.GITM_GEMINI_MODEL || undefined;
  if (env.GITM_VERTEX_CREDENTIALS) {
    return vertexProvider({
      keyFile: env.GITM_VERTEX_CREDENTIALS,
      project: env.GITM_VERTEX_PROJECT || undefined,
      location: env.GITM_VERTEX_LOCATION || undefined,
      model,
    });
  }
  if (env.GITM_GEMINI_API_KEY) {
    return geminiProvider({ apiKey: env.GITM_GEMINI_API_KEY, model });
  }
  return null;
}

/**
 * Wires the pairing queue. Jobs are always recorded, so wines added while no
 * API key is configured get their pairing once the key is set.
 */
export function setupPairing(
  db,
  updateClients,
  env = process.env,
  onPairingSaved = async () => {},
) {
  const { enqueue } = queueServices(db);
  const provider = createProvider(env);
  let worker = null;

  if (provider) {
    worker = startWorker(
      db,
      {
        [PAIRING_JOB]: pairingJobHandler(db, provider, async (wineId) => {
          updateClients();
          await onPairingSaved(wineId);
        }),
      },
      { delayMs: Number(env.GITM_PAIRING_DELAY_MS) || 5000 },
    );
    logger.info(
      `🍷  Pairing worker started (${provider.name}, ${provider.model})`,
    );
  } else {
    logger.warn(
      'No pairing provider configured (GITM_VERTEX_CREDENTIALS or GITM_GEMINI_API_KEY): pairing jobs are queued but not processed',
    );
  }

  const onWineAdded = async (wineId) => {
    await enqueue(PAIRING_JOB, { wineId });
    worker?.kick();
  };

  return { onWineAdded, worker };
}
