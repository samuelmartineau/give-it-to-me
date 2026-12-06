import React, { FC } from 'react';
import styled from 'styled-components';
import { WinePairingType } from '@/Cellar.type';
import { Card, Section, SectionTitle } from '@/components/Toolkit';

const Wrapper = styled(Card)`
  display: flex;
  flex-direction: column;
  gap: 16px;
  color: ${({ theme }) => theme.colors.text};
`;

const Summary = styled.p`
  margin: 0;
  font-size: 1rem;
  line-height: 1.5;
`;

const Groups = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 16px;
`;

const Label = styled.div`
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: ${({ theme }) => theme.colors.textMuted};
  margin-bottom: 6px;
`;

const List = styled.ul`
  margin: 0;
  padding-left: 18px;
  line-height: 1.5;
`;

const Facts = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`;

const Fact = styled.span`
  display: inline-block;
  padding: 3px 12px;
  border-radius: 999px;
  font-weight: 700;
  background: ${({ theme }) => theme.colors.primaryVarient};
  color: ${({ theme }) => theme.colors.primaryDark};
`;

const Note = styled.div`
  font-size: 0.8rem;
  color: ${({ theme }) => theme.colors.textMuted};
`;

const Group: FC<{ label: string; items: string[] }> = ({ label, items }) =>
  items.length ? (
    <div>
      <Label>{label}</Label>
      <List>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </List>
    </div>
  ) : null;

const WinePairing: FC<{ pairing: WinePairingType }> = ({ pairing }) => {
  const { drinkFrom, drinkUntil } = pairing;
  const window =
    drinkFrom && drinkUntil
      ? `À boire ${drinkFrom}–${drinkUntil}`
      : drinkUntil
        ? `À boire avant ${drinkUntil}`
        : null;

  return (
    <Section>
      <SectionTitle>Accords mets et vin</SectionTitle>
      <Wrapper>
        {pairing.summary && <Summary>{pairing.summary}</Summary>}
        {(pairing.servingTemperature || window) && (
          <Facts>
            {pairing.servingTemperature && (
              <Fact>Servir à {pairing.servingTemperature}</Fact>
            )}
            {window && <Fact>{window}</Fact>}
          </Facts>
        )}
        <Groups>
          <Group label="Plats" items={pairing.dishes} />
          <Group label="Fromages" items={pairing.cheeses} />
          <Group label="À éviter" items={pairing.avoid} />
        </Groups>
        <Note>Suggestions générées automatiquement.</Note>
      </Wrapper>
    </Section>
  );
};

export default WinePairing;
