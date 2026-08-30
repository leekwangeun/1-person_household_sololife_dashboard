import {
  BASE_HP,
  BASE_SPAWN_PER_S,
  BOSS_AT_MS,
  BOSS_HP,
  COMBO_WINDOW_MS,
  COMBO_XP,
  CONTACT_M,
  DESPAWN_M,
  ELITE_EVERY_MS,
  ELITE_HP,
  FODDER_HP,
  GPS_JUMP_M,
  HALO_DMG,
  HALO_RADIUS_M,
  HIT_IFRAME_MS,
  MAGNET_BASE_M,
  MAGNET_PER_RANK,
  MAGNET_RUN_BONUS_M,
  MAX_BURSTS,
  MAX_DT,
  MAX_ENEMIES,
  MAX_FLOATS,
  MAX_ORBS,
  MAX_PROJECTILES,
  NOVA_CD,
  NOVA_DMG,
  NOVA_RADIUS_M,
  ORB_SPEED,
  ORBIT_DMG,
  ORBIT_RADIUS_M,
  PULSE_CD,
  PULSE_DMG,
  PULSE_LIFE_MS,
  PULSE_RANGE_M,
  PULSE_SPEED,
  RAIL_CD,
  RAIL_DMG,
  RAIL_LIFE_MS,
  RAIL_PIERCE,
  RAIL_SPEED,
  RUN_MS,
  RUN_SPEED,
  RUNNER_HP,
  SPAWN_MAX_M,
  SPAWN_MIN_M,
  SPEED_CAP_MPS,
  SUPERNOVA_DMG,
  SUPERNOVA_RADIUS_M,
  TANK_HP,
  WALK_SPEED,
  XP_LEVEL_BASE,
  XP_LEVEL_GROWTH,
} from './config';
import { bearingDeg, destination, haversineMeters, moveTowards } from './geo';
import type {
  Burst,
  Enemy,
  EnemyKind,
  FloatText,
  GameState,
  JuiceEvent,
  LatLng,
  Orb,
  Player,
  Projectile,
  TickInput,
} from './types';
import { applyUpgrade, EMPTY_LOADOUT, rollCards } from './upgrades';
import type { UpgradeId } from './types';

export type Rng = () => number;

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function takeId(state: GameState): number {
  const id = state.nextId;
  state.nextId += 1;
  return id;
}

function fireRate(state: GameState): number {
  const haste = 1 + state.loadout.haste * 0.16;
  const run = state.player.speedMps >= RUN_SPEED ? 1.35 : state.player.speedMps >= WALK_SPEED ? 1.08 : 0.72;
  return haste * run;
}

function armorMul(state: GameState): number {
  return 1 / (1 + state.loadout.armor * 0.18);
}

function xpMul(state: GameState): number {
  const greed = 1 + state.loadout.greed * 0.2;
  const combo = 1 + Math.max(0, state.combo - 1) * COMBO_XP;
  return greed * combo;
}

function magnetM(state: GameState): number {
  const run = state.player.speedMps >= RUN_SPEED ? MAGNET_RUN_BONUS_M : 0;
  return MAGNET_BASE_M + state.loadout.magnet * MAGNET_PER_RANK + run;
}

function maxHpOf(armorRank: number): number {
  return BASE_HP + armorRank * 18;
}

function pushBurst(state: GameState, pos: LatLng, kind: Burst['kind'], nowMs: number): void {
  state.bursts.push({
    id: takeId(state),
    pos: { ...pos },
    kind,
    untilMs: nowMs + (kind === 'boss' || kind === 'evo' ? 900 : 420),
  });
  if (state.bursts.length > MAX_BURSTS) state.bursts.splice(0, state.bursts.length - MAX_BURSTS);
}

function pushFloat(state: GameState, pos: LatLng, text: string, nowMs: number): void {
  state.floats.push({
    id: takeId(state),
    pos: { ...pos },
    text,
    untilMs: nowMs + 700,
  });
  if (state.floats.length > MAX_FLOATS) state.floats.splice(0, state.floats.length - MAX_FLOATS);
}

function juice(state: GameState, event: JuiceEvent): void {
  state.lastJuice = event;
  state.juiceSeq += 1;
}

function enemyStats(kind: EnemyKind, minute: number): Omit<Enemy, 'id' | 'pos'> {
  const scale = 1 + minute * 0.18;
  if (kind === 'boss') {
    return {
      kind,
      hp: BOSS_HP * scale,
      maxHp: BOSS_HP * scale,
      speedMps: 2.05,
      xp: 48,
      radiusM: 16,
      contact: 28,
    };
  }
  if (kind === 'elite') {
    return {
      kind,
      hp: ELITE_HP * scale,
      maxHp: ELITE_HP * scale,
      speedMps: 2.5,
      xp: 18,
      radiusM: 12,
      contact: 18,
    };
  }
  if (kind === 'tank') {
    return {
      kind,
      hp: TANK_HP * scale,
      maxHp: TANK_HP * scale,
      speedMps: 1.55,
      xp: 8,
      radiusM: 11,
      contact: 14,
    };
  }
  if (kind === 'runner') {
    return {
      kind,
      hp: RUNNER_HP * scale,
      maxHp: RUNNER_HP * scale,
      speedMps: 3.4,
      xp: 4,
      radiusM: 8,
      contact: 8,
    };
  }
  return {
    kind,
    hp: FODDER_HP * scale,
    maxHp: FODDER_HP * scale,
    speedMps: 2.35,
    xp: 3,
    radiusM: 8,
    contact: 9,
  };
}

function spawnEnemy(
  state: GameState,
  rng: Rng,
  kind: EnemyKind,
  distMin = SPAWN_MIN_M,
  distMax = SPAWN_MAX_M,
): void {
  if (state.enemies.length >= MAX_ENEMIES) return;
  const bearing = rng() * 360;
  const dist = distMin + rng() * (distMax - distMin);
  const minute = state.elapsedMs / 60_000;
  const stats = enemyStats(kind, minute);
  state.enemies.push({
    id: takeId(state),
    pos: destination(state.player.pos, bearing, dist),
    ...stats,
  });
}

function rollKind(state: GameState, rng: Rng): EnemyKind {
  const t = state.elapsedMs / 1000;
  const r = rng();
  if (t > 180 && r < 0.08) return 'tank';
  if (t > 40 && r < 0.22) return 'runner';
  return 'fodder';
}

function spawnRate(state: GameState): number {
  const t = state.elapsedMs / 1000;
  return BASE_SPAWN_PER_S + t * 0.035;
}

function maybeSpecials(state: GameState, rng: Rng, dt: number): void {
  for (const at of BOSS_AT_MS) {
    if (state.elapsedMs >= at && state.elapsedMs < at + 200) {
      const existing = state.enemies.some((e) => e.kind === 'boss');
      if (!existing) spawnEnemy(state, rng, 'boss', 70, 90);
    }
  }
  if (
    state.elapsedMs > 20_000 &&
    Math.floor(state.elapsedMs / ELITE_EVERY_MS) !==
      Math.floor((state.elapsedMs - dt * 1000) / ELITE_EVERY_MS)
  ) {
    spawnEnemy(state, rng, 'elite', 55, 80);
  }
}

function nearestEnemy(state: GameState): Enemy | null {
  let best: Enemy | null = null;
  let bestD = Infinity;
  for (const e of state.enemies) {
    const d = haversineMeters(state.player.pos, e.pos);
    if (d < bestD && d <= PULSE_RANGE_M + 20) {
      best = e;
      bestD = d;
    }
  }
  return best;
}

function firePulse(state: GameState): void {
  const target = nearestEnemy(state);
  const heading = target
    ? bearingDeg(state.player.pos, target.pos)
    : state.player.heading;
  const rail = state.loadout.rail;
  const extra = Math.max(0, state.loadout.pulse - 1);
  const shots = rail ? 1 : 1 + Math.floor(extra / 2);
  for (let i = 0; i < shots; i += 1) {
    if (state.projectiles.length >= MAX_PROJECTILES) break;
    const spread = rail ? 0 : (i - (shots - 1) / 2) * 12;
    state.projectiles.push({
      id: takeId(state),
      pos: { ...state.player.pos },
      heading: heading + spread,
      speedMps: rail ? RAIL_SPEED : PULSE_SPEED,
      lifeMs: rail ? RAIL_LIFE_MS : PULSE_LIFE_MS,
      damage: (rail ? RAIL_DMG : PULSE_DMG) * (1 + extra * 0.18),
      pierce: rail ? RAIL_PIERCE : 1,
      radiusM: rail ? 7 : 4,
      kind: rail ? 'rail' : 'pulse',
    });
  }
}

function fireNova(state: GameState, nowMs: number): void {
  const superN = state.loadout.supernova;
  const radius = superN ? SUPERNOVA_RADIUS_M : NOVA_RADIUS_M;
  const dmg = (superN ? SUPERNOVA_DMG : NOVA_DMG) * (1 + state.loadout.nova * 0.15);
  pushBurst(state, state.player.pos, superN ? 'evo' : 'kill', nowMs);
  for (const e of state.enemies) {
    if (haversineMeters(state.player.pos, e.pos) <= radius) {
      e.hp -= dmg;
    }
  }
}

function tickOrbit(state: GameState, dt: number): void {
  if (state.loadout.orbit <= 0 && !state.loadout.halo) return;
  const radius = state.loadout.halo
    ? HALO_RADIUS_M
    : ORBIT_RADIUS_M + state.loadout.orbit * 2;
  const dps = (state.loadout.halo ? HALO_DMG : ORBIT_DMG) * (1 + state.loadout.orbit * 0.2);
  for (const e of state.enemies) {
    const d = haversineMeters(state.player.pos, e.pos);
    if (d <= radius) e.hp -= dps * dt;
  }
}

function advanceProjectiles(state: GameState, dt: number): void {
  const next: Projectile[] = [];
  for (const p of state.projectiles) {
    const life = p.lifeMs - dt * 1000;
    if (life <= 0) continue;
    const pos = destination(p.pos, p.heading, p.speedMps * dt);
    next.push({ ...p, pos, lifeMs: life });
  }
  state.projectiles = next;
}

function hitProjectiles(state: GameState, nowMs: number): void {
  const aliveProj: Projectile[] = [];
  for (const p of state.projectiles) {
    let pierce = p.pierce;
    for (const e of state.enemies) {
      if (e.hp <= 0) continue;
      if (haversineMeters(p.pos, e.pos) <= p.radiusM + e.radiusM) {
        e.hp -= p.damage;
        pierce -= 1;
        if (pierce <= 0) break;
      }
    }
    if (pierce > 0) aliveProj.push({ ...p, pierce });
  }
  state.projectiles = aliveProj;
  void nowMs;
}

function killEnemies(state: GameState, nowMs: number): void {
  const kept: Enemy[] = [];
  let kills = 0;
  let elite = false;
  let boss = false;
  for (const e of state.enemies) {
    if (e.hp > 0) {
      kept.push(e);
      continue;
    }
    kills += 1;
    if (e.kind === 'elite' || e.kind === 'boss') elite = true;
    if (e.kind === 'boss') boss = true;
    if (state.orbs.length < MAX_ORBS) {
      state.orbs.push({
        id: takeId(state),
        pos: { ...e.pos },
        xp: e.xp,
      });
    }
    pushBurst(
      state,
      e.pos,
      e.kind === 'boss' ? 'boss' : e.kind === 'elite' ? 'elite' : 'kill',
      nowMs,
    );
    if (e.kind !== 'fodder') {
      pushFloat(state, e.pos, e.kind === 'boss' ? 'BOSS DOWN' : 'ELITE', nowMs);
    }
  }
  state.enemies = kept;
  if (kills <= 0) return;
  state.kills += kills;
  state.combo += kills;
  state.comboUntil = nowMs + COMBO_WINDOW_MS;
  state.bestCombo = Math.max(state.bestCombo, state.combo);
  if (kills >= 2) pushFloat(state, state.player.pos, `x${state.combo}`, nowMs);
  juice(state, boss ? { type: 'boss' } : { type: 'kill', combo: state.combo, elite });
}

function moveEnemies(state: GameState, dt: number): void {
  const stillSlow = state.player.speedMps < WALK_SPEED ? 1.35 : 1;
  const next: Enemy[] = [];
  for (const e of state.enemies) {
    const d = haversineMeters(e.pos, state.player.pos);
    if (d > DESPAWN_M) continue;
    const step = e.speedMps * stillSlow * dt;
    next.push({ ...e, pos: moveTowards(e.pos, state.player.pos, step) });
  }
  state.enemies = next;
}

function contactDamage(state: GameState, nowMs: number): void {
  if (nowMs < state.iFrameUntil) return;
  let hit = 0;
  for (const e of state.enemies) {
    if (haversineMeters(state.player.pos, e.pos) <= CONTACT_M + e.radiusM * 0.15) {
      hit += e.contact;
    }
  }
  if (hit <= 0) return;
  const dmg = hit * armorMul(state);
  state.hp = Math.max(0, state.hp - dmg);
  state.iFrameUntil = nowMs + HIT_IFRAME_MS;
  juice(state, { type: 'hit' });
  if (state.hp <= 0) state.status = 'dead';
}

function collectOrbs(state: GameState, dt: number): void {
  const mag = magnetM(state);
  const kept: Orb[] = [];
  let gained = 0;
  for (const orb of state.orbs) {
    const d = haversineMeters(state.player.pos, orb.pos);
    if (d <= 6) {
      gained += orb.xp;
      continue;
    }
    if (d <= mag) {
      const pos = moveTowards(orb.pos, state.player.pos, ORB_SPEED * dt);
      kept.push({ ...orb, pos });
    } else {
      kept.push(orb);
    }
  }
  state.orbs = kept;
  if (gained > 0) {
    state.xp += gained * xpMul(state);
  }
}

function maybeLevel(state: GameState, rng: Rng, nowMs: number): void {
  if (state.status !== 'running') return;
  if (state.xp < state.xpToLevel) return;
  while (state.xp >= state.xpToLevel) {
    state.xp -= state.xpToLevel;
    state.level += 1;
    state.xpToLevel = Math.round(XP_LEVEL_BASE * XP_LEVEL_GROWTH ** (state.level - 1));
  }
  state.cards = rollCards(state.loadout, rng);
  if (state.cards.length === 0) return;
  state.status = 'levelup';
  pushBurst(state, state.player.pos, 'level', nowMs);
  juice(state, { type: 'level' });
}

function expireFx(state: GameState, nowMs: number): void {
  state.bursts = state.bursts.filter((b) => b.untilMs > nowMs);
  state.floats = state.floats.filter((f) => f.untilMs > nowMs);
}

function advanceTravel(state: GameState): void {
  const moved = haversineMeters(state.lastPos, state.player.pos);
  if (moved >= 0.12 && moved <= GPS_JUMP_M) state.distanceM += moved;
  state.lastPos = { ...state.player.pos };
  state.player = {
    ...state.player,
    speedMps: clamp(state.player.speedMps, 0, SPEED_CAP_MPS),
  };
}

export function createGame(opts: {
  origin: LatLng;
  nowMs: number;
  seedMode: boolean;
  rng?: Rng;
}): GameState {
  const rng = opts.rng ?? Math.random;
  const origin = { ...opts.origin };
  const state: GameState = {
    status: 'running',
    seedMode: opts.seedMode,
    player: { pos: origin, heading: 0, speedMps: 0 },
    hp: BASE_HP,
    maxHp: BASE_HP,
    iFrameUntil: opts.nowMs + 1500,
    elapsedMs: 0,
    distanceM: 0,
    lastPos: origin,
    xp: 0,
    xpToLevel: XP_LEVEL_BASE,
    level: 1,
    kills: 0,
    combo: 0,
    comboUntil: 0,
    bestCombo: 0,
    loadout: { ...EMPTY_LOADOUT },
    enemies: [],
    projectiles: [],
    orbs: [],
    bursts: [],
    floats: [],
    cards: [],
    pulseCd: 0.2,
    novaCd: 1.2,
    nextId: 1,
    spawnAcc: 0,
    lastJuice: null,
    juiceSeq: 0,
  };
  for (let i = 0; i < 8; i += 1) spawnEnemy(state, rng, 'fodder', 28, 55);
  return state;
}

export function tick(state: GameState, input: TickInput, rng: Rng = Math.random): GameState {
  if (state.status === 'dead' || state.status === 'won' || state.status === 'levelup') {
    return state;
  }
  const next: GameState = {
    ...state,
    player: { ...input.player },
    loadout: { ...state.loadout },
    enemies: state.enemies.map((e) => ({ ...e, pos: { ...e.pos } })),
    projectiles: state.projectiles.map((p) => ({ ...p, pos: { ...p.pos } })),
    orbs: state.orbs.map((o) => ({ ...o, pos: { ...o.pos } })),
    bursts: [...state.bursts],
    floats: [...state.floats],
    cards: [...state.cards],
    lastPos: { ...state.lastPos },
    lastJuice: null,
  };
  const dt = clamp(input.dt, 0, MAX_DT);
  next.elapsedMs += dt * 1000;
  if (next.elapsedMs >= RUN_MS) {
    next.status = 'won';
    juice(next, { type: 'win' });
    return next;
  }
  advanceTravel(next);
  if (input.nowMs > next.comboUntil) next.combo = 0;

  next.spawnAcc += spawnRate(next) * dt;
  while (next.spawnAcc >= 1) {
    next.spawnAcc -= 1;
    spawnEnemy(next, rng, rollKind(next, rng));
  }
  maybeSpecials(next, rng, dt);

  const rate = fireRate(next);
  next.pulseCd -= dt * rate;
  if (next.pulseCd <= 0) {
    firePulse(next);
    next.pulseCd = next.loadout.rail ? RAIL_CD : PULSE_CD;
  }
  if (next.loadout.nova > 0 || next.loadout.supernova) {
    next.novaCd -= dt * rate;
    if (next.novaCd <= 0) {
      fireNova(next, input.nowMs);
      next.novaCd = NOVA_CD / (1 + next.loadout.nova * 0.12);
    }
  }

  advanceProjectiles(next, dt);
  hitProjectiles(next, input.nowMs);
  tickOrbit(next, dt);
  killEnemies(next, input.nowMs);
  moveEnemies(next, dt);
  contactDamage(next, input.nowMs);
  collectOrbs(next, dt);
  maybeLevel(next, rng, input.nowMs);
  expireFx(next, input.nowMs);
  return next;
}

export function pickUpgrade(state: GameState, id: UpgradeId): GameState {
  if (state.status !== 'levelup') return state;
  const loadout = applyUpgrade(state.loadout, id);
  const evolved =
    (id === 'pulse' && loadout.rail && !state.loadout.rail) ||
    (id === 'orbit' && loadout.halo && !state.loadout.halo) ||
    (id === 'nova' && loadout.supernova && !state.loadout.supernova);
  const maxHp = maxHpOf(loadout.armor);
  const hp = state.hp + (maxHp - state.maxHp);
  const next: GameState = {
    ...state,
    status: 'running',
    loadout,
    cards: [],
    maxHp,
    hp: Math.min(maxHp, hp),
    lastJuice: evolved
      ? {
          type: 'evo',
          weapon: loadout.rail && !state.loadout.rail
            ? 'rail'
            : loadout.halo && !state.loadout.halo
              ? 'halo'
              : 'supernova',
        }
      : { type: 'level' },
    juiceSeq: state.juiceSeq + 1,
  };
  return next;
}
