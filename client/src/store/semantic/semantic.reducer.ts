export const SEMANTIC_SEARCH_REQUEST = 'SEMANTIC_SEARCH_REQUEST';
export const SEMANTIC_SEARCH_SUCCESS = 'SEMANTIC_SEARCH_SUCCESS';
export const SEMANTIC_SEARCH_FAILURE = 'SEMANTIC_SEARCH_FAILURE';

export type SemanticResult = { wineId: number; score: number };

export type State = {
  // The last query sent: an answer to an older one is ignored.
  query: string;
  results: SemanticResult[];
  status: 'idle' | 'loading' | 'done' | 'error' | 'off';
};

const defaultState: State = { query: '', results: [], status: 'idle' };

export const semanticSearchRequest = (query: string) =>
  <const>{ type: SEMANTIC_SEARCH_REQUEST, payload: { query } };
export const semanticSearchSuccess = (
  query: string,
  results: SemanticResult[],
) => <const>{ type: SEMANTIC_SEARCH_SUCCESS, payload: { query, results } };
export const semanticSearchFailure = (query: string, off: boolean) =>
  <const>{ type: SEMANTIC_SEARCH_FAILURE, payload: { query, off } };

type Actions = ReturnType<
  | typeof semanticSearchRequest
  | typeof semanticSearchSuccess
  | typeof semanticSearchFailure
>;

export default (state: State = defaultState, action: Actions): State => {
  switch (action.type) {
    case SEMANTIC_SEARCH_REQUEST:
      return { ...state, query: action.payload.query, status: 'loading' };
    case SEMANTIC_SEARCH_SUCCESS:
      if (action.payload.query !== state.query) return state;
      return { ...state, results: action.payload.results, status: 'done' };
    case SEMANTIC_SEARCH_FAILURE:
      if (action.payload.query !== state.query) return state;
      return {
        ...state,
        results: [],
        status: action.payload.off ? 'off' : 'error',
      };
    default:
      return state;
  }
};
