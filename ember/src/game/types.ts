export type LatLng = {
  lat: number;
  lng: number;
};

export type GameStatus = 'running' | 'levelup' | 'won' | 'dead';

export type WeaponId = 'pulse' | 'orbit' | 'nova';
export type EvolvedId = 'rail' | 'halo' | 'supernova';
export type PassiveId = 'magnet' | 'haste' | 'armor' | 'greed';
export type UpgradeId = WeaponId | PassiveId;

export type EnemyKind = 'fodder' | 'runner' | 'tank' | 'elite' | 'boss';

export type Player = {
  pos: LatLng;
  heading: number;
  speedMps: number;
};

export type Enemy = {
  id: number;
  kind: EnemyKind;
  pos: LatLng;
  hp: number;
  maxHp: number;
  speedMps: number;
  xp: number;
  radiusM: number;
  contact: number;
};

export type Projectile = {
  id: number;
  pos: LatLng;
  heading: number;
  speedMps: number;
  lifeMs: number;
  damage: number;
  pierce: number;
  radiusM: number;
  kind: 'pulse' | 'rail' | 'nova';
};

export type Orb = {
  id: number;
  pos: LatLng;
  xp: number;
};

export type Burst = {
  id: number;
  pos: LatLng;
  kind: 'kill' | 'elite' | 'boss' | 'level' | 'evo';
  untilMs: number;
};

export type FloatText = {
  id: number;
  pos: LatLng;
  text: string;
  untilMs: number;
};

export type JuiceEvent =
  | { type: 'kill'; combo: number; elite: boolean }
  | { type: 'boss' }
  | { type: 'level' }
  | { type: 'evo'; weapon: EvolvedId }
  | { type: 'hit' }
  | { type: 'win' };

export type Loadout = {
  pulse: number;
  orbit: number;
  nova: number;
  magnet: number;
  haste: number;
  armor: number;
  greed: number;
  rail: boolean;
  halo: boolean;
  supernova: boolean;
};

export type UpgradeCard = {
  id: UpgradeId;
  title: string;
  body: string;
  tag: string;
};

export type GameState = {
  status: GameStatus;
  seedMode: boolean;
  player: Player;
  hp: number;
  maxHp: number;
  iFrameUntil: number;
  elapsedMs: number;
  distanceM: number;
  lastPos: LatLng;
  xp: number;
  xpToLevel: number;
  level: number;
  kills: number;
  combo: number;
  comboUntil: number;
  bestCombo: number;
  loadout: Loadout;
  enemies: Enemy[];
  projectiles: Projectile[];
  orbs: Orb[];
  bursts: Burst[];
  floats: FloatText[];
  cards: UpgradeCard[];
  pulseCd: number;
  novaCd: number;
  nextId: number;
  spawnAcc: number;
  lastJuice: JuiceEvent | null;
  juiceSeq: number;
};

export type TickInput = {
  nowMs: number;
  dt: number;
  player: Player;
};
