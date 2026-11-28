import React from 'react';
import styled, { css } from 'styled-components';
import config from '~/config';
import { WineEnhanced } from '@/Cellar.type';
import { layoutOutsideBottles } from './layout';
import OutsideBottle from './OutsideBottle';

const {
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  BOX_BORDER_SIZE,
  BOX_BORDER_COLOR,
  BOX_COLOR,
  SELECTED_COLOR,
} = config.cellar;

export const OUTSIDE_ZONE_LABEL = 'Hors des casiers';
const ZONE_X = BOX_BORDER_SIZE;
const ZONE_Y = CANVAS_HEIGHT + 1;
const ZONE_WIDTH = CANVAS_WIDTH - 2 * BOX_BORDER_SIZE;
/** Room taken above the zone box by its label. */
const LABEL_OFFSET = 1;

const Zone = styled.rect<{ $selectable: boolean; $selected: boolean }>`
  transition: fill 0.15s;

  ${({ $selectable }) =>
    $selectable &&
    css`
      cursor: pointer;

      &:hover {
        fill: #cfe0f5;
      }
    `}

  ${({ $selected }) =>
    $selected &&
    css`
      fill: #cfe0f5;
      stroke: ${SELECTED_COLOR};
      stroke-width: 1.2;
    `}
`;

/** Extra canvas height the zone needs under the cellar plan. */
export const getOutsideZoneExtraHeight = (wines: WineEnhanced[]) =>
  wines.length === 0
    ? 0
    : LABEL_OFFSET + layoutOutsideBottles(wines, ZONE_WIDTH).height + 2;

type Props = {
  wines: WineEnhanced[];
  selected?: boolean;
  selectedWineId?: number;
  onSelect?: () => void;
};

/**
 * The "Hors des casiers" zone drawn under the cellar plan, like a box: it
 * holds the bottles that have no cell, at made-up positions.
 */
const CellarOutsideZone = ({
  wines,
  selected = false,
  selectedWineId,
  onSelect,
}: Props) => {
  if (wines.length === 0) return null;
  const { bottles, height } = layoutOutsideBottles(
    wines,
    ZONE_WIDTH,
    selectedWineId,
  );
  return (
    <g data-e2e="outside-zone">
      <text x="2" y={ZONE_Y - 1.5} fill="#3a3335" fontSize="5" fontWeight="700">
        {OUTSIDE_ZONE_LABEL}
      </text>
      <Zone
        x={ZONE_X}
        y={ZONE_Y + LABEL_OFFSET}
        width={ZONE_WIDTH}
        height={height}
        strokeWidth={BOX_BORDER_SIZE}
        stroke={BOX_BORDER_COLOR}
        fill={BOX_COLOR}
        $selectable={!!onSelect}
        $selected={selected}
        onClick={onSelect}
        role={onSelect ? 'button' : undefined}
        aria-label={OUTSIDE_ZONE_LABEL}
      />
      <g transform={`translate(${ZONE_X} ${ZONE_Y + LABEL_OFFSET})`}>
        {bottles.map((bottle) => (
          <OutsideBottle key={bottle.key} bottle={bottle} />
        ))}
      </g>
    </g>
  );
};

export default CellarOutsideZone;
