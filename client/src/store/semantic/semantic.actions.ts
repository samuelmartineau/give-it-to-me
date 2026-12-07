import {
  semanticSearchFailure,
  semanticSearchRequest,
  semanticSearchSuccess,
} from './semantic.reducer';

// Asks the server for the wines closest in meaning to the query. When the
// server says semantic search is off, the client stops asking.
export const searchSemantic =
  (query: string) =>
  async (dispatch, getState, { semanticSearch }) => {
    if (getState().semantic.status === 'off') return;
    if (getState().semantic.query === query) return;
    dispatch(semanticSearchRequest(query));
    try {
      const { results } = await semanticSearch(query);
      dispatch(semanticSearchSuccess(query, results));
    } catch (error) {
      dispatch(semanticSearchFailure(query, error?.status === 503));
    }
  };
