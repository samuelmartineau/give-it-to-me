import { ArrayKeys } from './utils';
import { State } from './search.reducer';
import { Haystack, fuzzyMatch, strictMatch, tokenize } from './textMatch';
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
  const candidates = wines.all.filter((wineId) =>
    matchesFilters(wines.map[wineId], filters),
  );
  const tokens = tokenize(filters.name);
  if (!tokens.length) {
    return { wineIds: candidates, approximate: false };
  }

  const exact = candidates.filter(
    (wineId) => index[wineId] && strictMatch(tokens, index[wineId]),
  );
  if (exact.length) {
    return { wineIds: exact, approximate: false };
  }

  const approximate = candidates.filter(
    (wineId) => index[wineId] && fuzzyMatch(tokens, index[wineId]),
  );
  return { wineIds: approximate, approximate: approximate.length > 0 };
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
  if (state.name && state.name.length) {
    count += 1;
  }
  return count;
};
