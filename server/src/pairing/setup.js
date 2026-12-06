import logger from '../utils/logger.js';
import { queueServices, startWorker } from '../queue/queue.js';
import { claudeProvider } from './claude.js';
import { geminiProvider } from './gemini.js';
import { PAIRING_JOB, pairingJobHandler } from './services.js';

// Claude is used when its key is set, Gemini otherwise.
export function createProvider(env = process.env) {
  if (env.GITM_ANTHROPIC_API_KEY) {
    return claudeProvider({
      apiKey: env.GITM_ANTHROPIC_API_KEY,
      model: env.GITM_CLAUDE_MODEL || undefined,
    });
  }
  if (env.GITM_GEMINI_API_KEY) {
    return geminiProvider({
      apiKey: env.GITM_GEMINI_API_KEY,
      model: env.GITM_GEMINI_MODEL || undefined,
    });
  }
  return null;
}

/**
 * Wires the pairing queue. Jobs are always recorded, so wines added while no
 * API key is configured get their pairing once a key is set.
 */
export function setupPairing(db, updateClients, env = process.env) {
  const { enqueue } = queueServices(db);
  const provider = createProvider(env);
  let worker = null;

  if (provider) {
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
      'No pairing API key set (GITM_ANTHROPIC_API_KEY or GITM_GEMINI_API_KEY): pairing jobs are queued but not processed',
    );
  }

  const onWineAdded = async (wineId) => {
    await enqueue(PAIRING_JOB, { wineId });
    worker?.kick();
  };

  return { onWineAdded, worker };
}
