import logger from '../utils/logger.js';
import { queueServices, startWorker } from '../queue/queue.js';
import { geminiProvider } from './gemini.js';
import { PAIRING_JOB, pairingJobHandler } from './services.js';

/**
 * Wires the pairing queue. Jobs are always recorded, so wines added while no
 * API key is configured get their pairing once the key is set.
 */
export function setupPairing(db, updateClients, env = process.env) {
  const { enqueue } = queueServices(db);
  let worker = null;

  if (env.GITM_GEMINI_API_KEY) {
    const provider = geminiProvider({
      apiKey: env.GITM_GEMINI_API_KEY,
      model: env.GITM_GEMINI_MODEL || undefined,
    });
    worker = startWorker(
      db,
      { [PAIRING_JOB]: pairingJobHandler(db, provider, () => updateClients()) },
      { delayMs: Number(env.GITM_PAIRING_DELAY_MS) || 5000 },
    );
    logger.info(
      `🍷  Pairing worker started (${provider.name}, ${provider.model})`,
    );
  } else {
    logger.warn(
      'GITM_GEMINI_API_KEY is not set: pairing jobs are queued but not processed',
    );
  }

  const onWineAdded = async (wineId) => {
    await enqueue(PAIRING_JOB, { wineId });
    worker?.kick();
  };

  return { onWineAdded, worker };
}
