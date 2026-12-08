// Tables added after the initial schema. Every statement is idempotent so it
// can run on each server start against an existing production database.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS "jobs" (
    "id" integer not null primary key autoincrement,
    "type" varchar(255) NOT NULL,
    "payload" TEXT NOT NULL DEFAULT '{}',
    "status" TEXT CHECK( status IN ('PENDING','RUNNING','DONE','FAILED') ) NOT NULL DEFAULT 'PENDING',
    "attempts" integer NOT NULL DEFAULT 0,
    "runAt" datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT,
    "createdAt" datetime default CURRENT_TIMESTAMP,
    "updatedAt" datetime default CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS jobs_status_run_at ON jobs (status, runAt);

CREATE TRIGGER IF NOT EXISTS jobs_updated_at
AFTER UPDATE On jobs
BEGIN
   UPDATE jobs SET updatedAt = CURRENT_TIMESTAMP WHERE id = NEW.id;
END;

CREATE TABLE IF NOT EXISTS "winePairings" (
    "wineId" integer not null primary key,
    "data" TEXT NOT NULL,
    "provider" varchar(255) NOT NULL,
    "model" varchar(255),
    "createdAt" datetime default CURRENT_TIMESTAMP,
    "updatedAt" datetime default CURRENT_TIMESTAMP,
    foreign key("wineId") references "wines"("id")
);

CREATE TABLE IF NOT EXISTS "wineEmbeddings" (
    "wineId" integer not null primary key,
    "model" varchar(255) NOT NULL,
    "textHash" varchar(64) NOT NULL,
    "vector" BLOB NOT NULL,
    "updatedAt" datetime default CURRENT_TIMESTAMP,
    foreign key("wineId") references "wines"("id")
);

-- Vectors of a wine's pairing items, by kind ('goesWith': dishes and
-- cheeses, 'avoid'), all the vectors of a kind one after the other.
CREATE TABLE IF NOT EXISTS "wineItemEmbeddings" (
    "wineId" integer not null,
    "kind" varchar(32) NOT NULL,
    "model" varchar(255) NOT NULL,
    "vectors" BLOB NOT NULL,
    primary key("wineId", "kind"),
    foreign key("wineId") references "wines"("id")
);

-- Replaced by wineItemEmbeddings.
DROP TABLE IF EXISTS "wineAvoidEmbeddings";
`;

function ensureSchema(db) {
  return db.execAsync(SCHEMA);
}

export { ensureSchema, SCHEMA };
