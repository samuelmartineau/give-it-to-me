import React, { useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate, useSearch } from '@tanstack/react-router';
import styled from 'styled-components';
import SearchIcon from '@mui/icons-material/SearchRounded';
import WinesList from './WinesList';
import {
  syncUrlParams,
  getSearchResult,
  updateInputFilter,
  searchSemantic,
  isSemanticPending,
  RootState,
} from '@/store';
import {
  parseQuery,
  removeDetected,
  DetectedFilter,
} from '@/store/search/queryParser';
import { TextField } from '@/components/Toolkit';
import SearchFiltersButton from './Filters/SearchFiltersButton';
import SelectedFiltersChips from './Filters/SelectedFiltersChips';
import EmptyResults from './EmptyResults';
import RelatedWines from './RelatedWines';
import DetectedFilters from './DetectedFilters';

// Pause in the typing before asking the server for the semantic results.
const SEMANTIC_DELAY_MS = 350;
import { SearchParams } from '@/routes/search';

const Bar = styled.div`
  display: flex;
  gap: 12px;
  align-items: stretch;
`;

const SearchBox = styled.label`
  position: relative;
  flex: 1;

  & > svg {
    position: absolute;
    left: 16px;
    top: 50%;
    transform: translateY(-50%);
    font-size: 1.8rem;
    color: ${({ theme }) => theme.colors.textMuted};
    pointer-events: none;
  }
`;

const SearchInput = styled(TextField)`
  min-height: 60px;
  padding-left: 56px;
  font-size: 1.2rem;
`;

const Count = styled.h2`
  margin: 24px 0 8px;
  font-size: 1.4rem;
`;

const Hint = styled.p`
  margin: 0 0 16px;
  color: ${({ theme }) => theme.colors.textMuted};
`;

export const Search: React.FC = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate({ from: '/search' });
  const { wineIds, approximate, detected, semanticQuery } =
    useSelector(getSearchResult);
  const semanticLoading = useSelector(isSemanticPending);
  const count = wineIds.length;
  const name = useSelector((state: RootState) => state.search.name);
  const searchParams = useSearch({ from: '/search' });

  useEffect(() => {
    // Sync URL params with Redux store when search params change
    //@ts-ignore
    dispatch(syncUrlParams(searchParams));
  }, [searchParams, dispatch]);

  useEffect(() => {
    if (!semanticQuery) return;
    const timer = window.setTimeout(() => {
      //@ts-ignore
      dispatch(searchSemantic(semanticQuery));
    }, SEMANTIC_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [semanticQuery, dispatch]);

  const setName = (value: string) => {
    dispatch(updateInputFilter({ name: 'name', value }));
    navigate({
      search: (prev: SearchParams) => ({ ...prev, name: value || undefined }),
      replace: true,
    });
  };

  const onNameChange = (event: React.ChangeEvent<HTMLInputElement>) =>
    setName(event.currentTarget.value);

  const onRemoveDetected = (filter: DetectedFilter) =>
    setName(removeDetected(parseQuery(name), filter));

  return (
    <div>
      <Bar>
        <SearchBox>
          <SearchIcon />
          <SearchInput
            type="search"
            value={name ?? ''}
            onChange={onNameChange}
            placeholder="Un vin, un plat, une envie…"
            aria-label="Rechercher un vin par nom, appellation, millésime ou plat"
          />
        </SearchBox>
        <SearchFiltersButton />
      </Bar>
      <DetectedFilters detected={detected} onRemove={onRemoveDetected} />
      <SelectedFiltersChips />
      {(count > 0 || !semanticQuery) && (
        <>
          <Count>
            {count} vin{count > 1 && 's'} trouvé{count > 1 && 's'}
          </Count>
          {approximate && (
            <Hint>
              Aucun résultat exact pour « {name} », voici les vins qui s’en
              rapprochent.
            </Hint>
          )}
        </>
      )}
      <WinesList />
      <RelatedWines hasTextResults={count > 0} />
      {semanticLoading && <Hint>Recherche par le sens…</Hint>}
      <EmptyResults />
    </div>
  );
};

export default Search;
