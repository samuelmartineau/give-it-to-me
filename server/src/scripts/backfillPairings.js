// Queues a pairing job for every wine in stock that has no pairing yet.
// The running server processes them one by one.
// Usage: GITM_DB_FILE=/path/to/db.db node src/scripts/backfillPairings.js
import { getDB } from '../utils/db.js';
import { ensureSchema } from '../queue/schema.js';
import { queueServices } from '../queue/queue.js';
import { PAIRING_JOB, pairingServices } from '../pairing/services.js';

const db = getDB({ filename: process.env.GITM_DB_FILE, showLogs: false });

await ensureSchema(db);
const wineIds = await pairingServices(db).getWineIdsWithoutPairing();
const { enqueue } = queueServices(db);
for (const wineId of wineIds) {
  await enqueue(PAIRING_JOB, { wineId });
}
console.log(`Queued ${wineIds.length} pairing job(s).`);
db.close();
