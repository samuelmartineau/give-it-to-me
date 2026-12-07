import logger from '../utils/logger.js';

const DEFAULT_MAX_ATTEMPTS = 5;

// Minutes to wait before retry n (1-based): 1, 4, 9, 16…
const backoffMinutes = (attempts) => attempts * attempts;

const enqueue =
  (db) =>
  async (type, payload = {}) => {
    const serialized = JSON.stringify(payload);
    const existing = await db.getAsync(
      `SELECT id FROM jobs
       WHERE type = $type AND payload = $payload
       AND status IN ('PENDING', 'RUNNING')`,
      { $type: type, $payload: serialized },
    );
    if (existing) {
      return existing.id;
    }
    return db.insertAsync(
      'INSERT INTO jobs (type, payload) VALUES ($type, $payload)',
      { $type: type, $payload: serialized },
    );
  };

// types: only claim jobs of these types, so that several workers with their
// own pace (a rate limited API, a local model…) can share the table.
const claimNextJob =
  (db) =>
  async (types = null) => {
    const params = {};
    let typeFilter = '';
    if (types?.length) {
      typeFilter = `AND type IN (${types.map((_, i) => `$type${i}`).join(', ')})`;
      types.forEach((type, i) => {
        params[`$type${i}`] = type;
      });
    }
    const job = await db.getAsync(
      `UPDATE jobs
     SET status = 'RUNNING', attempts = attempts + 1
     WHERE id = (
       SELECT id FROM jobs
       WHERE status = 'PENDING' AND runAt <= CURRENT_TIMESTAMP ${typeFilter}
       ORDER BY runAt, id
       LIMIT 1
     )
     RETURNING *`,
      params,
    );
    if (job) {
      job.payload = JSON.parse(job.payload);
    }
    return job;
  };

const completeJob = (db) => (id) =>
  db.runAsync(
    "UPDATE jobs SET status = 'DONE', lastError = NULL WHERE id = $id",
    {
      $id: id,
    },
  );

const failJob =
  (db) =>
  (job, error, maxAttempts = DEFAULT_MAX_ATTEMPTS) => {
    const message = String(error?.message || error).slice(0, 2000);
    if (job.attempts >= maxAttempts) {
      return db.runAsync(
        "UPDATE jobs SET status = 'FAILED', lastError = $error WHERE id = $id",
        { $id: job.id, $error: message },
      );
    }
    return db.runAsync(
      `UPDATE jobs
       SET status = 'PENDING', lastError = $error,
       runAt = datetime('now', $delay)
       WHERE id = $id`,
      {
        $id: job.id,
        $error: message,
        $delay: `+${backoffMinutes(job.attempts)} minutes`,
      },
    );
  };

// Jobs left RUNNING by a crash or restart go back to the queue.
const requeueStaleJobs =
  (db) =>
  (types = null) => {
    if (!types?.length) {
      return db.runAsync(
        "UPDATE jobs SET status = 'PENDING' WHERE status = 'RUNNING'",
      );
    }
    const params = {};
    types.forEach((type, i) => {
      params[`$type${i}`] = type;
    });
    return db.runAsync(
      `UPDATE jobs SET status = 'PENDING'
       WHERE status = 'RUNNING'
       AND type IN (${types.map((_, i) => `$type${i}`).join(', ')})`,
      params,
    );
  };

export const queueServices = (db) => ({
  enqueue: enqueue(db),
  claimNextJob: claimNextJob(db),
  completeJob: completeJob(db),
  failJob: failJob(db),
  requeueStaleJobs: requeueStaleJobs(db),
});

/**
 * Processes jobs one at a time, in the server process.
 * handlers: { [jobType]: async (payload) => void }. The worker only claims
 * jobs of these types.
 * delayMs: pause between two jobs, to stay under the provider's rate limit.
 */
export function startWorker(
  db,
  handlers,
  { delayMs = 5000, idleMs = 30000, maxAttempts = DEFAULT_MAX_ATTEMPTS } = {},
) {
  const { claimNextJob, completeJob, failJob, requeueStaleJobs } =
    queueServices(db);
  let timer = null;
  let running = false;
  let stopped = false;
  let idle = true;
  const types = Object.keys(handlers);

  const schedule = (ms) => {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(tick, ms);
  };

  async function processOne() {
    const job = await claimNextJob(types);
    if (!job) return false;
    const handler = handlers[job.type];
    try {
      if (!handler) {
        throw new Error(`No handler for job type "${job.type}"`);
      }
      await handler(job.payload);
      await completeJob(job.id);
      logger.info(`✅  Job ${job.id} (${job.type}) done`);
    } catch (error) {
      logger.error(`❌  Job ${job.id} (${job.type}) failed: ${error.message}`);
      await failJob(job, error, handler ? maxAttempts : 1);
    }
    return true;
  }

  async function tick() {
    if (running || stopped) return;
    running = true;
    let didWork = false;
    try {
      didWork = await processOne();
    } catch (error) {
      logger.error(error.stack);
    } finally {
      running = false;
    }
    idle = !didWork;
    schedule(didWork ? delayMs : idleMs);
  }

  const ready = requeueStaleJobs(types).then(() => schedule(0));

  return {
    ready,
    // Wake an idle worker right away, e.g. after a job was enqueued. A busy
    // worker picks the job up after its delay, which keeps the rate limit.
    kick: () => {
      if (!running && idle) schedule(0);
    },
    processOne,
    stop: () => {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
