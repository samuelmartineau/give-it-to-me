export type CellarType = WineAndBottles[];

export type WineAndBottles = WineType & { bottles: BottleType[] };

export type WineType = {
  id: number;
  blur: string;
  name: string;
  source: string;
  wineCategory: string;
  wineType: string;
  thumbnailFileName: string;
  pictureFileName: string;
  positionComment: string;
  isInBoxes: boolean;
  _deleted: boolean;
  isFavorite: boolean;
  bottleType: number;
  year: number;
  wineFamily: number;
  stock: number;
  count: number;
  created_at: Date;
  bottlesCount: number;
  pairing?: WinePairingType;
};

export type WinePairingType = {
  summary: string;
  dishes: string[];
  cheeses: string[];
  avoid: string[];
  servingTemperature: string;
  drinkFrom: number | null;
  drinkUntil: number | null;
};

export type WineEnhanced = WineType & { bottleIds: number[] };

export type BottleType = {
  id: number;
  wineId: number;
  box: number;
  cell: number;
  deleted: boolean;
};

export type WineFamilyType = {
  id: number;
  name: string;
};

export type EnhancedBottleType = {
  wine_id: number;
  color: string;
} & BottleType;
