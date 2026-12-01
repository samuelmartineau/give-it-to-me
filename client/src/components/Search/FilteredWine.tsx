import React from 'react';
import styled from 'styled-components';
import { connect, ConnectedProps } from 'react-redux';
import { WineCard } from '@/components/Wine/WineCard';
import { getWineById, isWineFiltered, RootState } from '@/store';
import { WineEnhanced } from '@/Cellar.type';

const WineCardStyled = styled(WineCard)`
  align-self: center;
  justify-self: center;
`;

type Props = {
  children: (wine: WineEnhanced) => React.ReactElement;
} & PropsFromRedux;

const FilteredWine: React.FC<Props> = ({ isFiltered, wine, children }) => {
  if (!isFiltered) {
    return null;
  }
  return <WineCardStyled wine={wine}>{children}</WineCardStyled>;
};

const connector = connect(
  (state: RootState, { wineId }: { wineId: number }) => ({
    wine: getWineById(state, wineId),
    isFiltered: isWineFiltered(state, wineId),
  })
);

type PropsFromRedux = ConnectedProps<typeof connector>;

export default connector(FilteredWine);
