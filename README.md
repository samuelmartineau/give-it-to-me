# Give It To Me

A wine cellar manager: a React client (Vite) and an Express + SQLite API server.

## Requirements

Node.js 26 (see `.nvmrc`). Image processing uses [sharp](https://sharp.pixelplumbing.com/), which ships its own prebuilt binaries, so ImageMagick and GraphicsMagick are no longer needed.

## Project layout

| Folder     | Content                                         |
| ---------- | ----------------------------------------------- |
| `client/`  | React + Vite front end                          |
| `server/`  | Express API server (SQLite, sharp)              |
| `scripts/` | Database init and sample data scripts           |
| `config/`  | Shared cellar, wine and bottle type definitions |
| `data/`    | SQL schema and seed data                        |
| `e2e/`     | Cypress end-to-end tests                        |

Each folder has its own `package.json`, so install them separately:

```
npm install
npm install --prefix client
npm install --prefix server
npm install --prefix scripts
npm install --prefix e2e   # only needed for end-to-end tests
```

## Development

### Database

Create the `db_v1.db` tables, then optionally fill them with sample data:

```
npm run init
npm run sample
```

### Run

```
npm run dev
```

starts, in parallel:

- the API server on port 4000 (`nodemon`, restarts on change)
- a static file server for pictures on port 3005 (serves `files/`)
- the Vite client dev server on http://localhost:3000, which proxies `/api` and `/sse` to the API server and `/files` to the picture server

The dev environment (`GITM_SERVER_PORT`, `GITM_DB_FILE`, `GITM_FILE_DIRECTORY`) lives in `scripts/dev.env` and is loaded with `node --env-file`, so it works the same on Windows, macOS and Linux without bash. The `files/` folder is created on first start.

### Scripts

Root:

| Script            | Description                                            |
| ----------------- | ------------------------------------------------------ |
| `npm run dev`     | Start API server, picture server and client dev server |
| `npm run dev:cdn` | Serve `files/` on port 3005 only                       |
| `npm run init`    | Create the database tables in `db_v1.db`               |
| `npm run sample`  | Insert sample data into `db_v1.db`                     |

Client (`npm run <script> --prefix client`):

| Script    | Description                             |
| --------- | --------------------------------------- |
| `dev`     | Vite dev server                         |
| `build`   | Type check and build into `client/dist` |
| `preview` | Preview the production build            |
| `lint`    | ESLint                                  |

Server (`npm run <script> --prefix server`):

| Script  | Description             |
| ------- | ----------------------- |
| `dev`   | API server with nodemon |
| `start` | API server              |
| `test`  | Jest tests              |
| `lint`  | ESLint                  |

### End-to-end tests

```
npm run start --prefix e2e   # creates a fresh test DB and starts the app (runs in CI)
npm run open --prefix e2e    # opens the Cypress UI
```

## Production

The client and the server are built and deployed separately: CI builds the client (`npm run build --prefix client`) and `deploy.sh` copies `client/dist`, the server and `config/` to the VPS, then restarts the `cave` pm2 process.

Server env variables:

```
GITM_SERVER_PORT=3000 # server port
GITM_FILE_DIRECTORY=/gitm/files # location where pictures are stored
GITM_DB_FILE=/db_v1.db # DB filename
GITM_API_SENTRY_DSN= # optional, Sentry DSN for the API
GITM_VERTEX_CREDENTIALS=/etc/gitm/vertex-sa.json # optional, service account JSON key for Gemini through Vertex AI (used first)
GITM_VERTEX_PROJECT= # optional, Google Cloud project, defaults to the service account's
GITM_VERTEX_LOCATION=global # optional, Vertex AI location, e.g. europe-west1
GITM_GEMINI_API_KEY= # optional, Gemini API key (AI Studio) for food pairings
GITM_GEMINI_MODEL=gemini-3.5-flash-lite # optional, Gemini model
GITM_PAIRING_DELAY_MS=5000 # optional, pause between two pairing calls
GITM_SEMANTIC_SEARCH= # optional, "off" disables the semantic search
GITM_EMBEDDING_CACHE_DIR=~/.cache/gitm-models # optional, where the embedding model is downloaded
GITM_EMBEDDING_MODEL=Xenova/multilingual-e5-small # optional, embedding model (an e5 model)
GITM_SEARCH_MIN_SCORE=0.8 # optional, similarity under which a wine is not proposed
```

### Food pairings

The AI Studio endpoint rejects some datacenter IPs ("User location is not supported"); Vertex AI is the fallback for those servers. For Vertex, create a service account with the "Vertex AI User" role (`roles/aiplatform.user`), download a JSON key for it, and point `GITM_VERTEX_CREDENTIALS` to that file (`chmod 600`).

When a wine is added, the server queues a `wine.pairing` job in the `jobs` table of the SQLite database. A worker inside the server process asks Gemini (through Vertex AI with a service account, or the AI Studio API with a key) for dishes, cheeses, foods to avoid, serving temperature and drinking window, and stores the answer in `winePairings`. The wine page shows it. Failed jobs are retried with a growing delay (1, 4, 9, 16 minutes) and marked `FAILED` after 5 attempts.

Without `GITM_VERTEX_CREDENTIALS` or `GITM_GEMINI_API_KEY`, jobs are still queued and run once the key is set. The `jobs` and `winePairings` tables are created on server start, so no migration is needed.

To queue every wine in stock that has no pairing yet (the running server then works through them):

```
GITM_DB_FILE=/db_v1.db npm run backfill:pairings --prefix server
```

### Semantic search

The search bar understands queries such as "un rouge pour un gigot". Each wine in stock is described by a short text (name, appellation, colour, category, vintage and the dishes and cheeses of its pairing), turned into a vector by `multilingual-e5-small`. The model runs inside the server process on the CPU through `transformers.js`: no external service, about 120 MB downloaded once into `GITM_EMBEDDING_CACHE_DIR` on first use, and 200-300 MB of RAM once loaded.

`transformers.js` uses `onnxruntime-node`, whose install script downloads a CUDA GPU build on Linux by default: `deploy.sh` sets `ONNXRUNTIME_NODE_INSTALL=skip` so that `npm ci` only keeps the CPU build (the CUDA download alone gets the install killed on a 2 GB VPS). Do the same for a manual install on the server.

Vectors are computed by `wine.embedding` jobs in the same `jobs` table, when a wine is added and again when its pairing is saved, and stored in `wineEmbeddings`. On start, the server queues every wine in stock whose vector is missing or out of date (changed text or model), so no backfill command is needed. All vectors are kept in memory and compared at each search (a few hundred wines take well under a millisecond).

The whole search runs on the server, in `GET /api/search?q=…` (plus the filters of the filters panel as query parameters): filters read from the query (colour, category, vintage, "avant 2018", "favoris"), a typo-tolerant text match on name, appellation, vintage and source, then the semantic results the text did not find, with the matching dish of the pairing when there is one. It returns one answer (`wineIds`, `related`, `detected`) that the client only renders. With `GITM_SEMANTIC_SEARCH=off`, or while the model is not ready, the text search still answers.

Client build env variables (read by Vite from the environment or a `.env` file in `client/`):

```
GITM_OWNER=Samuel # Cellar owner name shown in the UI
SENTRY_DSN= # optional, Sentry DSN for the client
SENTRY_ORG= SENTRY_PROJECT= SENTRY_AUTH_TOKEN= # optional, upload source maps
```
