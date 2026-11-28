import config from '~/config';
import { WineEnhanced } from '@/Cellar.type';

const { CELL_SIZE, SELECTED_COLOR } = config.cellar;
const { WINE_TYPES } = config.wineTypes;

/** Bottle radius by bottle type: a regular bottle is as big as in a cell. */
const RADIUS_BY_BOTTLE_TYPE: Record<string, number> = {
  '0': 1.5,
  '1': CELL_SIZE / 2 - 0.1,
  '2': 2.4,
  '3': 2.9,
  '4': 3.3,
};

const PADDING = 1.2;
const GAP = 0.5;
const MIN_HEIGHT = 8;

export type OutsideBottle = {
  key: string;
  wineId: number;
  cx: number;
  cy: number;
  r: number;
  color: string;
};

/**
 * Wines stored outside the boxes have no cell: give each of their bottles a
 * made-up spot in the "Hors des casiers" zone. Bottles are packed left to
 * right, one wine after another, in rows that wrap at `width`.
 */
export const layoutOutsideBottles = (
  wines: WineEnhanced[],
  width: number,
  selectedWineId?: number,
) => {
  const bottles: OutsideBottle[] = [];
  let x = PADDING;
  let rowTop = PADDING;
  let row: OutsideBottle[] = [];
  let rowHeight = 0;

  // Sit every bottle of a full row on the row's bottom line.
  const closeRow = () => {
    row.forEach((bottle) => {
      bottle.cy = rowTop + rowHeight - bottle.r;
    });
    bottles.push(...row);
    rowTop += rowHeight + GAP;
    row = [];
    rowHeight = 0;
    x = PADDING;
  };

  wines.forEach((wine) => {
    const r =
      RADIUS_BY_BOTTLE_TYPE[wine.bottleType] ?? RADIUS_BY_BOTTLE_TYPE[1];
    const color =
      wine.id === selectedWineId
        ? SELECTED_COLOR
        : (WINE_TYPES[wine.wineType]?.color ?? 'black');
    for (let i = 0; i < wine.bottlesCount; i++) {
      if (row.length > 0 && x + 2 * r > width - PADDING) closeRow();
      row.push({
        key: `${wine.id}-${i}`,
        wineId: wine.id,
        cx: x + r,
        cy: 0,
        r,
        color,
      });
      x += 2 * r + GAP;
      rowHeight = Math.max(rowHeight, 2 * r);
    }
  });
  if (row.length > 0) closeRow();

  const height = Math.max(MIN_HEIGHT, rowTop - GAP + PADDING);
  return { bottles, height };
};
