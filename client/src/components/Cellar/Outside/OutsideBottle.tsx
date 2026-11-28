import React from 'react';
import { OutsideBottle as OutsideBottleType } from './layout';

type Props = {
  bottle: OutsideBottleType;
  onSelect?: (wineId: number) => void;
};

const OutsideBottle = ({ bottle, onSelect }: Props) => (
  <circle
    cx={bottle.cx}
    cy={bottle.cy}
    r={bottle.r}
    fill={bottle.color}
    stroke="rgba(0, 0, 0, 0.35)"
    strokeWidth={0.25}
    pointerEvents={onSelect ? undefined : 'none'}
    style={onSelect ? { cursor: 'pointer' } : undefined}
    onClick={onSelect && (() => onSelect(bottle.wineId))}
  />
);

export default OutsideBottle;
