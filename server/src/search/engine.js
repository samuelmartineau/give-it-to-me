import {
  buildHaystack,
  fuzzyMatch,
  normalize,
  strictMatch,
  tokenize,
} from './textMatch.js';
import { parseQuery } from './queryParser.js';
import logger from '../utils/logger.js';

const MAX_RELATED = 12;

const getWinesForSearch = (db) =>
  db.allAsync(`
  SELECT w.id, w.name, w.year, w.source, w.wineType, w.wineCategory,
  w.wineFamily, w.isInBoxes, wf.name AS appellation, p.data AS pairing,
  (CASE WHEN f._deleted = '0' THEN 1 ELSE 0 END) AS isFavorite
  FROM wines AS w
  LEFT JOIN wineFamilies AS wf ON wf.id = w.wineFamily
  LEFT JOIN favorites AS f ON f.wineId = w.id
  LEFT JOIN winePairings AS p ON p.wineId = w.id
  WHERE w.bottlesCount > 0
  ORDER BY w.id`);

const parsePairing = (value) => {
  try {
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
};

// Filters chosen in the filters panel.
const matchesFilters = (wine, filters) => {
  if (filters.favorites && !wine.isFavorite) return false;
  if (filters.outsideBoxes && wine.isInBoxes) return false;
  if (filters.wineTypes?.length && !filters.wineTypes.includes(wine.wineType)) {
    return false;
  }
  if (
    filters.wineCategories?.length &&
    !filters.wineCategories.includes(wine.wineCategory)
  ) {
    return false;
  }
  if (
    filters.wineFamilies?.length &&
    !filters.wineFamilies.includes(wine.wineFamily)
  ) {
    return false;
  }
  if (filters.minYear && wine.year < filters.minYear) return false;
  if (filters.maxYear && wine.year > filters.maxYear) return false;
  return true;
};

// Filters read from the query.
const matchesDetected = (wine, detected) => {
  const types = detected.flatMap((filter) => filter.wineType ?? []);
  const categories = detected.flatMap((filter) => filter.wineCategory ?? []);
  if (types.length && !types.includes(wine.wineType)) return false;
  if (categories.length && !categories.includes(wine.wineCategory))
    return false;
  return detected.every(
    (filter) =>
      (!filter.favorites || wine.isFavorite) &&
      (filter.minYear === undefined || wine.year >= filter.minYear) &&
      (filter.maxYear === undefined || wine.year <= filter.maxYear),
  );
};

// The first item that shares a word with the query (same first 5 letters,
// to tolerate plurals and small variations).
const findMatchingItem = (items, textTokens) => {
  const tokens = textTokens.filter((token) => token.length >= 4);
  return items.find((item) =>
    normalize(item)
      .split(' ')
      .some(
        (word) =>
          word.length >= 4 &&
          tokens.some(
            (token) =>
              word.startsWith(token.slice(0, 5)) ||
              token.startsWith(word.slice(0, 5)),
          ),
      ),
  );
};

// Why a semantic result was proposed: a dish or cheese of its pairing that
// shares a word with the query.
export const getPairingReason = (pairing, textTokens) => {
  if (!pairing) return null;
  const match = findMatchingItem(
    [...(pairing.dishes ?? []), ...(pairing.cheeses ?? [])],
    textTokens,
  );
  return match ? `Accord : ${match}` : null;
};

// True when the query names something the wine should not be served with.
export const isAvoided = (pairing, textTokens) =>
  !!findMatchingItem(pairing?.avoid ?? [], textTokens);

/**
 * The whole wine search, in one place:
 * 1. the filters of the filters panel;
 * 2. the filters read from the query ("rouge", "avant 2018"…);
 * 3. a text match on name, appellation, vintage and source (typo tolerant
 *    when nothing matches exactly). The query taken literally also matches,
 *    so "clos blanc" still finds the red wine named Clos Blanc;
 * 4. the semantic search, for the wines the text did not find.
 *
 * semanticSearch: async (query) => [{ wineId, score }], or null when off.
 */
export async function searchWines(
  db,
  semanticSearch,
  { query = '', filters = {} },
) {
  const wines = (await getWinesForSearch(db)).map((wine) => ({
    ...wine,
    isInBoxes: !!wine.isInBoxes,
    isFavorite: !!wine.isFavorite,
    pairing: parsePairing(wine.pairing),
  }));
  const base = wines.filter((wine) => matchesFilters(wine, filters));
  const response = {
    wineIds: base.map((wine) => wine.id),
    approximate: false,
    related: [],
    detected: [],
    semantic: semanticSearch ? 'on' : 'off',
  };

  const allTokens = tokenize(query);
  if (!allTokens.length) return response;

  const parsed = parseQuery(query);
  const { textTokens, detected } = parsed;
  response.detected = detected.map(({ key, label, wordIndexes }) => ({
    key,
    label,
    wordIndexes,
  }));

  const haystacks = new Map(
    base.map((wine) => [
      wine.id,
      buildHaystack(wine.name, wine.appellation, wine.year, wine.source),
    ]),
  );
  const candidates = base.filter((wine) => matchesDetected(wine, detected));

  const literal = new Set(
    base
      .filter((wine) => strictMatch(allTokens, haystacks.get(wine.id)))
      .map((wine) => wine.id),
  );
  let matches;
  if (!textTokens.length) {
    matches = new Set(candidates.map((wine) => wine.id));
  } else {
    matches = new Set(
      candidates
        .filter((wine) => strictMatch(textTokens, haystacks.get(wine.id)))
        .map((wine) => wine.id),
    );
  }
  response.wineIds = base
    .filter((wine) => literal.has(wine.id) || matches.has(wine.id))
    .map((wine) => wine.id);

  if (!response.wineIds.length && textTokens.length) {
    response.wineIds = candidates
      .filter((wine) => fuzzyMatch(textTokens, haystacks.get(wine.id)))
      .map((wine) => wine.id);
    response.approximate = response.wineIds.length > 0;
  }

  if (semanticSearch && parsed.freeText) {
    try {
      const found = new Set(response.wineIds);
      const allowed = new Map(candidates.map((wine) => [wine.id, wine]));
      const results = await semanticSearch(query.trim());
      // One line per search, to check the threshold against real queries.
      logger.info(
        `🔎  "${query.trim()}": ${results.length} semantic result(s) over the threshold, best ${results[0]?.score?.toFixed(3) ?? '-'}`,
      );
      response.related = results
        .filter(
          ({ wineId }) =>
            allowed.has(wineId) &&
            !found.has(wineId) &&
            !isAvoided(allowed.get(wineId).pairing, textTokens),
        )
        .slice(0, MAX_RELATED)
        .map(({ wineId, score }) => ({
          wineId,
          score,
          reason: getPairingReason(allowed.get(wineId).pairing, textTokens),
        }));
    } catch (error) {
      response.semantic = 'error';
      response.semanticError = error.message;
    }
  }

  return response;
}
