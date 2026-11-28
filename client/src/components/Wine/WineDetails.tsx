import React, { FC } from 'react';
import { connect, ConnectedProps } from 'react-redux';
import styled from 'styled-components';
import config from '~/config';
import { RootState } from '@/store';
import { WineEnhanced } from '@/Cellar.type';

const { WINE_CATEGORIES } = config.wineTypes;

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  color: ${({ theme }) => theme.colors.text};
`;

const Label = styled.div`
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: ${({ theme }) => theme.colors.textMuted};
`;

const Family = styled.div`
  font-size: 1.3rem;
  font-weight: 700;
  line-height: 1.2;
  text-transform: capitalize;
`;

const Tags = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`;

const Tag = styled.span<{ strong?: boolean }>`
  display: inline-block;
  padding: 3px 12px;
  border-radius: 999px;
  font-size: 1rem;
  font-weight: 700;
  ${({ theme, strong }) =>
    strong
      ? `background: ${theme.colors.primary}; color: ${theme.colors.onPrimary};`
      : `background: ${theme.colors.primaryVarient}; color: ${theme.colors.primaryDark};`}
`;

const Info = styled.div`
  font-size: 1rem;
  line-height: 1.4;
  color: ${({ theme }) => theme.colors.textMuted};

  & strong {
    color: ${({ theme }) => theme.colors.text};
  }
`;

type RawProps = { wine: WineEnhanced; className?: string };

type Props = RawProps & PropsFromRedux;

const WineDetails: FC<Props> = ({ wine, wineFamily, className }) => {
  const category =
    wine.wineCategory !== 'REGULAR'
      ? WINE_CATEGORIES[wine.wineCategory]?.label
      : undefined;

  return (
    <Wrapper className={className}>
      <div>
        <Label>Appellation</Label>
        <Family>{wineFamily?.name.toLowerCase()}</Family>
      </div>
      <Tags>
        <Tag strong>{wine.year}</Tag>
        {category && <Tag>{category}</Tag>}
      </Tags>
      {wine.source && (
        <Info>
          Provenance : <strong>{wine.source}</strong>
        </Info>
      )}
      {!wine.isInBoxes && wine.positionComment && (
        <Info>
          Hors des casiers : <strong>{wine.positionComment}</strong>
        </Info>
      )}
    </Wrapper>
  );
};

const connector = connect((state: RootState, { wine }: RawProps) => ({
  wineFamily: state.wineFamilies.map[wine.wineFamily],
}));

type PropsFromRedux = ConnectedProps<typeof connector>;

export default connector(WineDetails);
