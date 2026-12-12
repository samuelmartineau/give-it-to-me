export const SEARCH_REQUEST = 'SEARCH_REQUEST';
export const SEARCH_SUCCESS = 'SEARCH_SUCCESS';
export const SEARCH_FAILURE = 'SEARCH_FAILURE';

export type DetectedFilter = {
  key: string;
  label: string;
  // Positions of the words of the query this filter was read from.
  wordIndexes: number[];
};

export type RelatedWine = {
  wineId: number;
  // Null when only the pairing named the food (no semantic search).
  score: number | null;
  reason: string | null;
};

export type SearchResponse = {
  wineIds: number[];
  // True when nothing matched exactly and typo-tolerant results are shown.
  approximate: boolean;
  // Wines close in meaning to the query that the text did not find.
  related: RelatedWine[];
  // Filters read from the query ("rouge", "2015"…).
  detected: DetectedFilter[];
  semantic: 'on' | 'off' | 'error';
};

export type State = SearchResponse & {
  // The request the results answer, or are awaited for: an answer to an
  // older request is ignored.
  requestKey: string | null;
  // Query the results were computed for.
  query: string;
  status: 'idle' | 'loading' | 'done' | 'error';
};

const defaultState: State = {
  requestKey: null,
  query: '',
  status: 'idle',
  wineIds: [],
  approximate: false,
  related: [],
  detected: [],
  semantic: 'off',
};

export const searchRequest = (requestKey: string) =>
  <const>{ type: SEARCH_REQUEST, payload: { requestKey } };
export const searchSuccess = (
  requestKey: string,
  query: string,
  response: SearchResponse,
) => <const>{ type: SEARCH_SUCCESS, payload: { requestKey, query, response } };
export const searchFailure = (requestKey: string) =>
  <const>{ type: SEARCH_FAILURE, payload: { requestKey } };

type Actions = ReturnType<
  typeof searchRequest | typeof searchSuccess | typeof searchFailure
>;

export default (state: State = defaultState, action: Actions): State => {
  switch (action.type) {
    case SEARCH_REQUEST:
      // The previous results stay on screen until the new ones arrive.
      return {
        ...state,
        requestKey: action.payload.requestKey,
        status: 'loading',
      };
    case SEARCH_SUCCESS:
      if (action.payload.requestKey !== state.requestKey) return state;
      return {
        ...state,
        ...action.payload.response,
        query: action.payload.query,
        status: 'done',
      };
    case SEARCH_FAILURE:
      if (action.payload.requestKey !== state.requestKey) return state;
      return { ...state, status: 'error' };
    default:
      return state;
  }
};
