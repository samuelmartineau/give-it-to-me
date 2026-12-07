import { ArrayKeys } from './utils';
import { State } from './search.reducer';

// The search itself runs on the server (GET /api/search): see
// store/searchResults.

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
