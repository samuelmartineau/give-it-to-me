import React from 'react';
import styled from 'styled-components';
import { DetectedFilter } from '@/store/searchResults/searchResults.reducer';

const Row = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin: 12px 0 0;
  color: ${({ theme }) => theme.colors.textMuted};
`;

const Chip = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 4px 12px;
  border: 1px solid ${({ theme }) => theme.colors.secondary};
  border-radius: 18px;
  background: ${({ theme }) => theme.colors.secondaryVarient};
  color: ${({ theme }) => theme.colors.secondary};
  font: inherit;
  font-size: 0.95rem;
  cursor: pointer;

  &::after {
    content: '×';
    font-size: 1.2rem;
    font-weight: bold;
  }
`;

type Props = {
  detected: DetectedFilter[];
  onRemove: (filter: DetectedFilter) => void;
};

// Filters read from the search text. Removing one takes its words out of the
// search.
const DetectedFilters: React.FC<Props> = ({ detected, onRemove }) => {
  if (!detected.length) return null;
  return (
    <Row>
      <span>Compris :</span>
      {detected.map((filter) => (
        <Chip
          key={filter.key}
          type="button"
          onClick={() => onRemove(filter)}
          aria-label={`Retirer « ${filter.label} » de la recherche`}
        >
          {filter.label}
        </Chip>
      ))}
    </Row>
  );
};

export default DetectedFilters;
