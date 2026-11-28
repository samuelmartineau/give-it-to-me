import React from 'react';
import { useDispatch, useSelector } from 'react-redux';
import config from '~/config';
import {
  getOutsideWines,
  RootState,
  selectOutsideWineToBrowse,
  selectOutsideBoxToBrowse,
} from '@/store';
import { layoutOutsideBottles } from '@/components/Cellar/Outside/layout';
import OutsideBottle from '@/components/Cellar/Outside/OutsideBottle';
import { OUTSIDE_ZONE_LABEL } from '@/components/Cellar/Outside/CellarOutsideZone';

const { BOX_BORDER_SIZE, BOX_BORDER_COLOR, BOX_COLOR } = config.cellar;

/** Zoomed-in width of the zone: about three boxes, so bottles are easy to tap. */
const WIDTH = 48;

/** Step 2 of browsing the "Hors des casiers" zone: tap a bottle to see its wine. */
const OutsideBottlesSelector = () => {
  const dispatch = useDispatch();
  const wines = useSelector(getOutsideWines);
  const selectedWineId = useSelector(
    (state: RootState) => state.browse.outsideWineId,
  );
  const { bottles, height } = layoutOutsideBottles(
    wines,
    WIDTH,
    selectedWineId,
  );
  const half = BOX_BORDER_SIZE / 2;

  return (
    <svg
      data-e2e="outside-bottles"
      viewBox={`${-half} ${-half} ${WIDTH + BOX_BORDER_SIZE} ${height + BOX_BORDER_SIZE}`}
      role="img"
      aria-label={OUTSIDE_ZONE_LABEL}
    >
      <rect
        width={WIDTH}
        height={height}
        strokeWidth={BOX_BORDER_SIZE / 2}
        stroke={BOX_BORDER_COLOR}
        fill={BOX_COLOR}
      />
      {bottles.map((bottle) => (
        <OutsideBottle
          key={bottle.key}
          bottle={bottle}
          onSelect={(wineId) =>
            dispatch(
              wineId === selectedWineId
                ? selectOutsideBoxToBrowse()
                : selectOutsideWineToBrowse(wineId),
            )
          }
        />
      ))}
    </svg>
  );
};

export default OutsideBottlesSelector;
