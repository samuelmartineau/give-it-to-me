import config from '../../../config/index.js';

const { WINE_TYPES, WINE_CATEGORIES } = config.wineTypes;

export const PAIRING_JOB = 'wine.pairing';

const toStringList = (value) =>
  Array.isArray(value)
    ? value.filter((item) => typeof item === 'string' && item.trim())
    : [];

const toYear = (value) => {
  const year = Number.parseInt(value, 10);
  return Number.isFinite(year) ? year : null;
};

export function normalizePairing(raw = {}) {
  return {
    summary: typeof raw.summary === 'string' ? raw.summary : '',
    dishes: toStringList(raw.dishes),
    cheeses: toStringList(raw.cheeses),
    avoid: toStringList(raw.avoid),
    servingTemperature:
      typeof raw.servingTemperature === 'string' ? raw.servingTemperature : '',
    drinkFrom: toYear(raw.drinkFrom),
    drinkUntil: toYear(raw.drinkUntil),
  };
}

const getWineForPairing = (db) => (wineId) =>
  db.getAsync(
    `SELECT w.id, w.name, w.year, w.wineType, w.wineCategory,
     wf.name AS appellation
     FROM wines AS w
     LEFT JOIN wineFamilies AS wf ON wf.id = w.wineFamily
     WHERE w.id = $id`,
    { $id: wineId },
  );

const savePairing = (db) => (wineId, pairing, provider) =>
  db.runAsync(
    `INSERT INTO winePairings (wineId, data, provider, model)
     VALUES ($wineId, $data, $provider, $model)
     ON CONFLICT(wineId) DO UPDATE SET
       data = excluded.data,
       provider = excluded.provider,
       model = excluded.model,
       updatedAt = CURRENT_TIMESTAMP`,
    {
      $wineId: wineId,
      $data: JSON.stringify(pairing),
      $provider: provider.name,
      $model: provider.model || null,
    },
  );

const getWineIdsWithoutPairing = (db) => async () => {
  const rows = await db.allAsync(
    `SELECT w.id FROM wines AS w
     LEFT JOIN winePairings AS p ON p.wineId = w.id
     WHERE p.wineId IS NULL AND w.bottlesCount > 0
     ORDER BY w.id`,
  );
  return rows.map((row) => row.id);
};

/**
 * Job handler: asks the provider for pairings and stores them.
 * onSaved is called after a pairing is stored, to refresh connected clients.
 */
export const pairingJobHandler =
  (db, provider, onSaved = () => {}) =>
  async ({ wineId }) => {
    const wine = await getWineForPairing(db)(wineId);
    if (!wine) {
      // The wine is gone: nothing to do, and no point retrying.
      return;
    }
    const raw = await provider.generatePairing({
      name: wine.name,
      appellation: wine.appellation,
      year: wine.year,
      type: WINE_TYPES[wine.wineType]?.label || wine.wineType,
      category:
        wine.wineCategory && wine.wineCategory !== 'REGULAR'
          ? WINE_CATEGORIES[wine.wineCategory]?.label || wine.wineCategory
          : undefined,
    });
    await savePairing(db)(wineId, normalizePairing(raw), provider);
    await onSaved(wineId);
  };

export const pairingServices = (db) => ({
  getWineForPairing: getWineForPairing(db),
  savePairing: savePairing(db),
  getWineIdsWithoutPairing: getWineIdsWithoutPairing(db),
});
