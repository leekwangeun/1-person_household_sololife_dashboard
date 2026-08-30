import {
  BLAZE_DISTANCE_M,
  BLAZE_KNOCKBACK_M,
  BLAZE_RADIUS_M,
  CATCH_LIGHT_M,
  CATCH_M,
  DEATH_RADIUS_M,
  EXTRA_SHADE_EVERY_MS,
  FLARE_KNOCKBACK_M,
  FLARE_LIGHT_M,
  FLARE_START,
  GPS_JUMP_M,
  GROW_RATE,
  ITEM_SPAWN_MAX_M,
  ITEM_SPAWN_MIN_M,
  LAMP_FEED,
  LAMP_LIFE_MS,
  LAMP_RANGE_M,
  MAX_DT,
  MAX_RADIUS_M,
  OIL_BOOST_M,
  PICKUP_M,
  RUN_FEED_SPEED,
  SHADE_BURN_FACTOR,
  SHADE_EXTRA_M,
  SHADE_MAX,
  SHADE_PUSH_EXTRA_M,
  SHADE_SPEED_MPS,
  SHADE_START_COUNT,
  SPEED_CAP_MPS,
  START_RADIUS_M,
  STILL_DECAY,
  WALK_DECAY,
  WALK_SPEED,
  WARMUP_GPS_MS,
  WARMUP_SEED_MS,
  WICK_LOCK_MS,
} from './config';
import { bearingDeg, destination, haversineMeters } from './geo';
import type {
  GameState,
  ItemType,
  Lamp,
  LatLng,
  Player,
  Shade,
  TickInput,
  WorldItem,
} from './types';

export type Rng = () => number;

export type CreateGameOpts = {
  origin: LatLng;
  nowMs: number;
  seedMode: boolean;
  rng?: Rng;
};

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function spawnAround(
  origin: LatLng,
  rng: Rng,
  minM: number,
  maxM: number,
): LatLng {
  const bearing = rng() * 360;
  const dist = minM + rng() * (maxM - minM);
  return destination(origin, bearing, dist);
}

function takeId(state: GameState): number {
  const id = state.nextId;
  state.nextId += 1;
  return id;
}

function makeItem(state: GameState, rng: Rng, type: ItemType): WorldItem {
  return {
    id: takeId(state),
    type,
    pos: spawnAround(
      state.player.pos,
      rng,
      ITEM_SPAWN_MIN_M,
      ITEM_SPAWN_MAX_M,
    ),
  };
}

function makeLamp(state: GameState, rng: Rng, nowMs: number): Lamp {
  return {
    id: takeId(state),
    pos: spawnAround(state.player.pos, rng, 90, 210),
    liveUntilMs: nowMs + LAMP_LIFE_MS,
  };
}

function makeShade(state: GameState, bearing: number, extraM: number): Shade {
  return {
    id: takeId(state),
    pos: destination(
      state.player.pos,
      bearing,
      state.radiusM + extraM,
    ),
  };
}

export function nearestShadeMeters(state: GameState): number | null {
  if (state.shades.length === 0) return null;
  let best = Infinity;
  for (const shade of state.shades) {
    const d = haversineMeters(state.player.pos, shade.pos);
    if (d < best) best = d;
  }
  return best;
}

export function createGame(opts: CreateGameOpts): GameState {
  const rng = opts.rng ?? Math.random;
  const warmupMs = opts.seedMode ? WARMUP_SEED_MS : WARMUP_GPS_MS;
  const player: Player = {
    pos: { ...opts.origin },
    heading: 0,
    speedMps: 0,
  };

  const state: GameState = {
    status: 'warmup',
    deathReason: null,
    seedMode: opts.seedMode,
    warmupMs,
    player,
    radiusM: START_RADIUS_M,
    shades: [],
    items: [],
    lamps: [],
    flares: FLARE_START,
    wickLockUntil: 0,
    blazeCharge: 0,
    elapsedMs: 0,
    distanceM: 0,
    lastPos: { ...opts.origin },
    nextId: 1,
  };

  state.items.push(makeItem(state, rng, 'oil'));
  state.items.push(makeItem(state, rng, 'oil'));
  state.items.push(makeItem(state, rng, 'wick'));
  state.lamps.push(makeLamp(state, rng, opts.nowMs));
  state.lamps.push(makeLamp(state, rng, opts.nowMs));
  state.lamps.push(makeLamp(state, rng, opts.nowMs));
  return state;
}

function nearLamp(state: GameState, nowMs: number): boolean {
  for (const lamp of state.lamps) {
    if (lamp.liveUntilMs <= nowMs) continue;
    if (haversineMeters(state.player.pos, lamp.pos) <= LAMP_RANGE_M) {
      return true;
    }
  }
  return false;
}

function feedRadius(state: GameState, dt: number, nowMs: number): void {
  const locked = nowMs < state.wickLockUntil;
  const lamp = nearLamp(state, nowMs);
  if (lamp) {
    state.radiusM = clamp(state.radiusM + LAMP_FEED * dt, DEATH_RADIUS_M, MAX_RADIUS_M);
    return;
  }
  if (locked) return;

  const speed = state.player.speedMps;
  if (speed >= RUN_FEED_SPEED) {
    const extra = (speed - WALK_SPEED) * GROW_RATE * dt * 0.35;
    state.radiusM = clamp(state.radiusM + extra, DEATH_RADIUS_M, MAX_RADIUS_M);
    return;
  }
  if (speed >= WALK_SPEED) {
    state.radiusM = clamp(state.radiusM - WALK_DECAY * dt, 0, MAX_RADIUS_M);
    return;
  }
  state.radiusM = clamp(state.radiusM - STILL_DECAY * dt, 0, MAX_RADIUS_M);
}

function maybeAwaken(state: GameState, rng: Rng): void {
  if (state.status !== 'warmup') return;
  if (state.elapsedMs < state.warmupMs) return;
  state.status = 'running';
  const jitter = rng() * 40;
  for (let i = 0; i < SHADE_START_COUNT; i += 1) {
    state.shades.push(
      makeShade(state, jitter + i * (360 / SHADE_START_COUNT), SHADE_EXTRA_M),
    );
  }
}

function maybeExtraShade(state: GameState): void {
  if (state.status !== 'running') return;
  if (state.shades.length >= SHADE_MAX) return;
  const afterWarmup = state.elapsedMs - state.warmupMs;
  const expected =
    SHADE_START_COUNT + Math.floor(afterWarmup / EXTRA_SHADE_EVERY_MS);
  if (state.shades.length < expected) {
    const bearing = (state.shades.length * 137.5) % 360;
    state.shades.push(makeShade(state, bearing, SHADE_EXTRA_M + 20));
  }
}

function moveShades(state: GameState, dt: number): void {
  if (state.status !== 'running') return;
  const step = SHADE_SPEED_MPS * dt;
  state.shades = state.shades.map((shade) => {
    const d = haversineMeters(shade.pos, state.player.pos);
    if (d <= 0.5) return shade;
    const pos = destination(
      shade.pos,
      bearingDeg(shade.pos, state.player.pos),
      Math.min(step, d),
    );
    return { ...shade, pos };
  });
}

function resolveShadeCombat(state: GameState): void {
  if (state.status !== 'running') return;

  for (const shade of state.shades) {
    const d = haversineMeters(state.player.pos, shade.pos);
    if (d <= CATCH_M && state.radiusM <= CATCH_LIGHT_M) {
      state.status = 'dead';
      state.deathReason = 'shade';
      return;
    }
  }

  const burnAt = state.radiusM * SHADE_BURN_FACTOR;
  state.shades = state.shades.map((shade) => {
    const d = haversineMeters(state.player.pos, shade.pos);
    if (d < burnAt) {
      const out = destination(
        state.player.pos,
        bearingDeg(state.player.pos, shade.pos),
        state.radiusM + SHADE_PUSH_EXTRA_M,
      );
      return { ...shade, pos: out };
    }
    return shade;
  });
}

function pickUp(state: GameState, rng: Rng, nowMs: number): void {
  const kept: WorldItem[] = [];
  let oil = 0;
  let wick = 0;
  for (const item of state.items) {
    if (haversineMeters(state.player.pos, item.pos) <= PICKUP_M) {
      if (item.type === 'oil') oil += 1;
      else wick += 1;
    } else {
      kept.push(item);
    }
  }
  if (oil > 0) {
    state.radiusM = clamp(state.radiusM + OIL_BOOST_M * oil, 0, MAX_RADIUS_M);
  }
  if (wick > 0) {
    state.wickLockUntil = nowMs + WICK_LOCK_MS * wick;
  }
  while (kept.filter((i) => i.type === 'oil').length < 2) {
    kept.push(makeItem(state, rng, 'oil'));
  }
  while (kept.filter((i) => i.type === 'wick').length < 1) {
    kept.push(makeItem(state, rng, 'wick'));
  }
  state.items = kept;
}

function refreshLamps(state: GameState, rng: Rng, nowMs: number): void {
  const live = state.lamps.filter((lamp) => lamp.liveUntilMs > nowMs);
  while (live.length < 3) {
    live.push(makeLamp(state, rng, nowMs));
  }
  state.lamps = live;
}

function advanceTravel(state: GameState): void {
  const moved = haversineMeters(state.lastPos, state.player.pos);
  if (moved >= 0.12 && moved <= GPS_JUMP_M) {
    state.distanceM += moved;
    state.blazeCharge = clamp(
      state.blazeCharge + moved / BLAZE_DISTANCE_M,
      0,
      1,
    );
  }
  state.lastPos = { ...state.player.pos };
  const speed = clamp(state.player.speedMps, 0, SPEED_CAP_MPS);
  state.player = { ...state.player, speedMps: speed };
}

export function tick(
  state: GameState,
  input: TickInput,
  rng: Rng = Math.random,
): GameState {
  if (state.status === 'dead') return state;
  const next: GameState = {
    ...state,
    player: { ...input.player },
    shades: state.shades.map((s) => ({ ...s, pos: { ...s.pos } })),
    items: state.items.map((i) => ({ ...i, pos: { ...i.pos } })),
    lamps: state.lamps.map((l) => ({ ...l })),
    lastPos: { ...state.lastPos },
  };
  const dt = clamp(input.dt, 0, MAX_DT);
  next.elapsedMs += dt * 1000;
  advanceTravel(next);
  feedRadius(next, dt, input.nowMs);
  pickUp(next, rng, input.nowMs);
  refreshLamps(next, rng, input.nowMs);
  maybeAwaken(next, rng);
  maybeExtraShade(next);
  moveShades(next, dt);
  resolveShadeCombat(next);
  if (next.radiusM <= DEATH_RADIUS_M && next.status !== 'dead') {
    next.status = 'dead';
    next.deathReason = 'ember';
  }
  return next;
}

export function throwFlare(state: GameState, shadeId: number): GameState {
  if (state.status === 'dead') return state;
  if (state.flares <= 0) return state;
  const shade = state.shades.find((s) => s.id === shadeId);
  if (!shade) return state;
  const pos = destination(
    state.player.pos,
    bearingDeg(state.player.pos, shade.pos),
    FLARE_KNOCKBACK_M + state.radiusM * 0.25,
  );
  return {
    ...state,
    flares: state.flares - 1,
    radiusM: clamp(state.radiusM + FLARE_LIGHT_M, 0, MAX_RADIUS_M),
    shades: state.shades.map((s) => (s.id === shadeId ? { ...s, pos } : s)),
  };
}

export function igniteBlaze(state: GameState): GameState {
  if (state.status === 'dead') return state;
  if (state.blazeCharge < 1) return state;
  const shades = state.shades.map((shade) => ({
    ...shade,
    pos: destination(
      state.player.pos,
      bearingDeg(state.player.pos, shade.pos),
      BLAZE_KNOCKBACK_M + state.radiusM,
    ),
  }));
  return {
    ...state,
    blazeCharge: 0,
    radiusM: BLAZE_RADIUS_M,
    shades,
  };
}