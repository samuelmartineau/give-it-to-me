import { State as SearchState } from '../search/search.reducer';
import {
  searchFailure,
  searchRequest,
  searchSuccess,
} from './searchResults.reducer';

export const toSearchParams = (search: SearchState) => {
  const params = new window.URLSearchParams();
  if (search.name?.trim()) params.set('q', search.name.trim());
  search.wineTypes.forEach((type) => params.append('wineTypes', type));
  search.wineCategories.forEach((category) =>
    params.append('wineCategories', category),
  );
  search.wineFamilies.forEach((id) =>
    params.append('wineFamilies', String(id)),
  );
  if (search.minYear) params.set('minYear', String(search.minYear));
  if (search.maxYear) params.set('maxYear', String(search.maxYear));
  if (search.favorites) params.set('favorites', 'true');
  if (search.outsideBoxes) params.set('outsideBoxes', 'true');
  return params;
};

// Runs the search on the server for the current query and filters.
// `force` asks again even for the same request, e.g. after the cellar changed.
export const fetchSearchResults =
  (force = false) =>
  async (dispatch, getState, { searchWines }) => {
    const { search, searchResults } = getState();
    const params = toSearchParams(search);
    const requestKey = params.toString();
    if (!force && searchResults.requestKey === requestKey) return;
    dispatch(searchRequest(requestKey));
    try {
      const response = await searchWines(params);
      dispatch(searchSuccess(requestKey, search.name ?? '', response));
    } catch (error) {
      console.error(error);
      dispatch(searchFailure(requestKey));
    }
  };
