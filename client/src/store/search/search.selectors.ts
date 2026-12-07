import { ArrayKeys } from './utils';
import { State } from './search.reducer';
import {
  Haystack,
  fuzzyMatch,
  normalize,
  strictMatch,
  tokenize,
} from './textMatch';
import { DetectedFilter, parseQuery } from './queryParser';
import { WineEnhanced } from '@/Cellar.type';

type WinesState = {
  all: number[];
  map: { [id: number]: WineEnhanced };
};

export type SearchIndex = { [wineId: number]: Haystack };

export type SearchResult = {
  wineIds: number[];
  // True when nothing matched exactly and typo-tolerant results are shown.
  approximate: boolean;
  // Filters read from the query ("rouge", "2015"…).
  detected: DetectedFilter[];
  // Wines allowed by every filter, including the detected ones: the pool the
  // semantic results are taken from.
  candidates: number[];
  // Query to send to the semantic search, empty when the query is only
  // filters.
  semanticQuery: string;
  // Normalised words left for the text search.
  textTokens: string[];
};

const matchesDetected = (wine: WineEnhanced, detected: DetectedFilter[]) => {
  const types = detected.flatMap((filter) => filter.wineType ?? []);
  const categories = detected.flatMap((filter) => filter.wineCategory ?? []);
  if (types.length && !(types as string[]).includes(wine.wineType)) {
    return false;
  }
  if (
    categories.length &&
    !(categories as string[]).includes(wine.wineCategory)
  ) {
    return false;
  }
  for (const filter of detected) {
    if (filter.favorites && !wine.isFavorite) return false;
    if (filter.minYear !== undefined && wine.year < filter.minYear)
      return false;
    if (filter.maxYear !== undefined && wine.year > filter.maxYear)
      return false;
  }
  return true;
};

const matchesFilters = (wine: WineEnhanced, filters: State) => {
  if (filters.favorites && !wine.isFavorite) {
    return false;
  }
  if (filters.outsideBoxes && !!wine.isInBoxes) {
    return false;
  }
  if (
    filters.wineCategories.length &&
    !(filters.wineCategories as string[]).includes(wine.wineCategory)
  ) {
    return false;
  }
  if (
    filters.wineTypes.length &&
    !(filters.wineTypes as string[]).includes(wine.wineType)
  ) {
    return false;
  }
  if (filters.minYear && wine.year < filters.minYear) {
    return false;
  }
  if (filters.maxYear && wine.year > filters.maxYear) {
    return false;
  }
  if (
    filters.wineFamilies.length &&
    !filters.wineFamilies.includes(wine.wineFamily)
  ) {
    return false;
  }
  return true;
};

export const searchWines = (
  wines: WinesState,
  index: SearchIndex,
  filters: State,
): SearchResult => {
  const base = wines.all.filter((wineId) =>
    matchesFilters(wines.map[wineId], filters),
  );
  const allTokens = tokenize(filters.name);
  const empty = {
    detected: [],
    candidates: base,
    semanticQuery: '',
    textTokens: [],
  };
  if (!allTokens.length) {
    return { wineIds: base, approximate: false, ...empty };
  }

  const parsed = parseQuery(filters.name);
  const candidates = base.filter((wineId) =>
    matchesDetected(wines.map[wineId], parsed.detected),
  );
  const { textTokens } = parsed;
  const semanticQuery = parsed.freeText ? (filters.name ?? '').trim() : '';
  const result = {
    detected: parsed.detected,
    candidates,
    semanticQuery,
    textTokens,
  };

  // The query taken literally still wins: "clos blanc" finds the red wine
  // named Clos Blanc, on top of the white wines matching "clos".
  const literal = new Set(
    base.filter(
      (wineId) => index[wineId] && strictMatch(allTokens, index[wineId]),
    ),
  );
  const exact = new Set(
    textTokens.length
      ? candidates.filter(
          (wineId) => index[wineId] && strictMatch(textTokens, index[wineId]),
        )
      : parsed.detected.length
        ? candidates
        : [],
  );
  const wineIds = base.filter(
    (wineId) => literal.has(wineId) || exact.has(wineId),
  );
  if (wineIds.length || !textTokens.length) {
    return { wineIds, approximate: false, ...result };
  }

  const approximate = candidates.filter(
    (wineId) => index[wineId] && fuzzyMatch(textTokens, index[wineId]),
  );
  return {
    wineIds: approximate,
    approximate: approximate.length > 0,
    ...result,
  };
};

// Why a semantic result was proposed: a dish or cheese of its pairing that
// shares a word with the query.
export const getPairingReason = (
  wine: WineEnhanced,
  textTokens: string[],
): string | null => {
  const pairing = wine.pairing;
  if (!pairing) return null;
  const tokens = textTokens.filter((token) => token.length >= 4);
  const items = [...(pairing.dishes ?? []), ...(pairing.cheeses ?? [])];
  const match = items.find((item) =>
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
  return match ? `Accord : ${match}` : null;
};

export const getFiltersCount = (state: State) => {
  let count = ArrayKeys.reduce((acc, key) => {
    return acc + state[key].length;
  }, 0);
  if (state.minYear !== undefined && state.minYear !== null) {
    count += 1;
  }
  if (state.maxYear !== undefined && state.maxYear !== null) {
    count += 1;
  }
  if (state.favorites) {
    count += 1;
  }
  if (state.outsideBoxes) {
    count += 1;
  }
  return count;
};
