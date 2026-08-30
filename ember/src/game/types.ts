export type LatLng = {
  lat: number;
  lng: number;
};

export type GameStatus = 'warmup' | 'running' | 'dead';

export type DeathReason = 'ember' | 'shade';

export type ItemType = 'oil' | 'wick';

export type Shade = {
  id: number;
  pos: LatLng;
};

export type WorldItem = {
  id: number;
  type: ItemType;
  pos: LatLng;
};

export type Lamp = {
  id: number;
  pos: LatLng;
  liveUntilMs: number;
};

export type Player = {
  pos: LatLng;
  heading: number;
  speedMps: number;
};

export type GameState = {
  status: GameStatus;
  deathReason: DeathReason | null;
  seedMode: boolean;
  warmupMs: number;
  player: Player;
  radiusM: number;
  shades: Shade[];
  items: WorldItem[];
  lamps: Lamp[];
  flares: number;
  wickLockUntil: number;
  blazeCharge: number;
  elapsedMs: number;
  distanceM: number;
  lastPos: LatLng;
  nextId: number;
};

export type TickInput = {
  nowMs: number;
  dt: number;
  player: Player;
};