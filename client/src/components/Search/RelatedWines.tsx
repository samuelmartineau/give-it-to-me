import React from 'react';
import { useSelector } from 'react-redux';
import styled from 'styled-components';
import { WineList } from '@/components/Toolkit';
import { WineCard } from '@/components/Wine/WineCard';
import { WineContentCard } from '@/components/Wine/WineContentCard';
import { getRelatedWines, RootState } from '@/store';

const Title = styled.h2`
  margin: 32px 0 4px;
  font-size: 1.4rem;
`;

const Hint = styled.p`
  margin: 0 0 16px;
  color: ${({ theme }) => theme.colors.textMuted};
`;

const Item = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
`;

const Reason = styled.p`
  margin: 0;
  font-size: 0.95rem;
  color: ${({ theme }) => theme.colors.textMuted};
  text-align: center;
`;

// Wines the text search did not find but that are close in meaning to the
// query, for example through the dishes of their food pairing.
const RelatedWines: React.FC<{ hasTextResults: boolean }> = ({
  hasTextResults,
}) => {
  const related = useSelector(getRelatedWines);
  const winesMap = useSelector((state: RootState) => state.wines.map);
  if (!related.length) return null;

  return (
    <section aria-label="Vins qui pourraient aller">
      <Title>
        {hasTextResults ? 'Ça pourrait aller aussi' : 'Ça pourrait aller'}
      </Title>
      <Hint>Trouvés d’après le sens de ta recherche et les accords.</Hint>
      <WineList>
        {related.map(({ wineId, reason }) => {
          const wine = winesMap[wineId];
          if (!wine) return null;
          return (
            <Item key={wineId}>
              <WineCard wine={wine}>
                {(current) => <WineContentCard wine={current} />}
              </WineCard>
              {reason && <Reason>{reason}</Reason>}
            </Item>
          );
        })}
      </WineList>
    </section>
  );
};

export default RelatedWines;
