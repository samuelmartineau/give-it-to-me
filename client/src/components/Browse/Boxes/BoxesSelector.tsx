import React from 'react';
import { useDispatch, useSelector } from 'react-redux';
import CellarContainer from '@/components/Cellar/CellarContainer';
import CellarBoxes from '@/components/Cellar/CellarBoxes';
import CellarBottles from '@/components/Cellar/CellarBottles';
import CellarCells from '@/components/Cellar/Cells/CellarCells';
import CellarOutsideZone, {
  getOutsideZoneExtraHeight,
} from '@/components/Cellar/Outside/CellarOutsideZone';
import { getCellId } from '@/components/Cellar/utils';
import {
  getOutsideWines,
  RootState,
  selectOutsideBoxToBrowse,
  unselectOutsideBoxToBrowse,
} from '@/store';
import ClickHandlerBox from './ClickHandlerBox';
import SelectedCell from './SelectedCell';

const BoxesSelector = () => {
  const dispatch = useDispatch();
  const outsideWines = useSelector(getOutsideWines);
  const outsideBox = useSelector(
    (state: RootState) => !!state.browse.outsideBox,
  );
  const outsideWineId = useSelector(
    (state: RootState) => state.browse.outsideWineId,
  );

  return (
    <CellarContainer extraHeight={getOutsideZoneExtraHeight(outsideWines)}>
      <CellarBoxes>
        {(boxId) => <ClickHandlerBox key={boxId} boxId={boxId} />}
      </CellarBoxes>
      <CellarBottles />
      <CellarCells>
        {(boxId, cellId) => (
          <SelectedCell
            key={getCellId(boxId, cellId)}
            boxId={boxId}
            cellId={cellId}
          />
        )}
      </CellarCells>
      <CellarOutsideZone
        wines={outsideWines}
        selected={outsideBox}
        selectedWineId={outsideWineId}
        onSelect={() =>
          dispatch(
            outsideBox
              ? unselectOutsideBoxToBrowse()
              : selectOutsideBoxToBrowse(),
          )
        }
      />
    </CellarContainer>
  );
};

export default BoxesSelector;
