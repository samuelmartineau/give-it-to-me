import express from 'express';
import compression from 'compression';
import config from '../../config/index.js';
import { createServer } from 'http';
import * as Sentry from '@sentry/node';
import fs from 'fs';
import path from 'path';

import logger from './utils/logger.js';
import { getDB } from './utils/db.js';
import app from './app.js';
import { updateDispatcher } from './updateDispatcher.js';
import { ensureSchema } from './queue/schema.js';
import { setupPairing } from './pairing/setup.js';
import { setupSearch } from './search/setup.js';
const PORT = process.env.GITM_SERVER_PORT || 3000;

const SERVER_VARIABLES = {
  FILE_DIRECTORY: process.env.GITM_FILE_DIRECTORY,
};

const db = getDB({
  filename: process.env.GITM_DB_FILE,
  showLogs: !process.env.NODE_ENV,
});

await ensureSchema(db);

const permFolderPath = path.join(
  SERVER_VARIABLES.FILE_DIRECTORY,
  config.UPLOADS_PERM_FOLDER,
);

if (!fs.existsSync(permFolderPath)) {
  fs.mkdirSync(permFolderPath, { recursive: true });
}

const server = express();

Sentry.init({ dsn: process.env.GITM_API_SENTRY_DSN });

server.use(compression());

const serverHttp = createServer(server);

const { updateClients } = updateDispatcher(serverHttp, db);

// The text of a wine changes with its pairing: re-embed it once saved.
const { search, onWineChanged } = await setupSearch(db);
const pairing = setupPairing(db, updateClients, process.env, onWineChanged);

const onWineAdded = async (wineId) => {
  await Promise.all([pairing.onWineAdded(wineId), onWineChanged(wineId)]);
};

app(server, db, updateClients, SERVER_VARIABLES, { onWineAdded, search });

serverHttp.listen(PORT, () => {
  logger.info(`🚀  Server started on http://localhost:${PORT}`);
});
