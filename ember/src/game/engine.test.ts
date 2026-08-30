import assert from 'node:assert/strict';
import {
  CATCH_LIGHT_M,
  DEATH_RADIUS_M,
  FLARE_START,
  MAX_RADIUS_M,
  START_RADIUS_M,
  WARMUP_SEED_MS,
} from './config';
import { createGame, igniteBlaze, nearestShadeMeters, throwFlare, tick } from './engine';
import { bearingDeg, destination, haversineMeters } from './geo';
import type { GameState, Player } from './types';

const origin = { lat: 37.5665, lng: 126.978 };
const rng = () => 0.42;

function playerAt(
  state: GameState,
  pos = state.player.pos,
  speedMps = 0,
  heading = 0,
): Player {
  return { pos: { ...pos }, heading, speedMps };
}

function step(
  state: GameState,
  opts: { seconds: number; speedMps?: number; nowMs?: number; pos?: { lat: number; lng: number } },
): GameState {
  let next = state;
  const dt = 0.1;
  const steps = Math.round(opts.seconds / dt);
  for (let i = 0; i < steps; i += 1) {
    const nowMs = (opts.nowMs ?? 0) + (i + 1) * 100;
    const pos = opts.pos ?? next.player.pos;
    next = tick(
      next,
      {
        nowMs,
        dt,
        player: playerAt(next, pos, opts.speedMps ?? 0),
      },
      rng,
    );
  }
  return next;
}

// 위도 1도는 약 111.2km
{
  const a = { lat: 37, lng: 127 };
  const b = { lat: 38, lng: 127 };
  const d = haversineMeters(a, b);
  assert.ok(Math.abs(d - 111_195) < 200, `haversine lat degree, got ${d}`);
}

{
  const start = { lat: 37.5, lng: 127 };
  const east = destination(start, 90, 1000);
  const d = haversineMeters(start, east);
  assert.ok(Math.abs(d - 1000) < 3, `destination 1km east, got ${d}`);
  const brg = bearingDeg(start, east);
  assert.ok(Math.abs(brg - 90) < 1, `bearing east, got ${brg}`);
}

{
  const game = createGame({ origin, nowMs: 0, seedMode: true, rng });
  assert.equal(game.status, 'warmup');
  assert.equal(game.flares, FLARE_START);
  assert.equal(game.radiusM, START_RADIUS_M);
  assert.equal(game.shades.length, 0);
  assert.equal(game.warmupMs, WARMUP_SEED_MS);
  assert.ok(game.items.length >= 3);
  assert.ok(game.lamps.length >= 3);
}

{
  const game = createGame({ origin, nowMs: 0, seedMode: true, rng });
  const still = step(game, { seconds: 4, speedMps: 0 });
  assert.ok(still.radiusM < game.radiusM - 20, 'standing still starves the ember');
}

{
  const game = createGame({ origin, nowMs: 0, seedMode: true, rng });
  const still = step(game, { seconds: 3, speedMps: 0 });
  const run = step(still, { seconds: 6, speedMps: 3.4 });
  assert.ok(run.radiusM > still.radiusM, 'running feeds the ember');
}

{
  const game = createGame({ origin, nowMs: 0, seedMode: true, rng });
  game.wickLockUntil = 20_000;
  const locked = step(game, { seconds: 3, speedMps: 0, nowMs: 0 });
  assert.equal(locked.radiusM, START_RADIUS_M, 'wick lock freezes decay');
}

{
  const game = createGame({ origin, nowMs: 0, seedMode: true, rng });
  const after = step(game, { seconds: 13, speedMps: 3.2 });
  assert.equal(after.status, 'running');
  assert.equal(after.shades.length, 4);
}

{
  let game = createGame({ origin, nowMs: 0, seedMode: true, rng });
  game = {
    ...game,
    status: 'running',
    elapsedMs: game.warmupMs,
    radiusM: CATCH_LIGHT_M - 2,
    shades: [
      {
        id: 99,
        pos: destination(origin, 0, 8),
      },
    ],
  };
  const dead = tick(
    game,
    { nowMs: 1_000, dt: 0.1, player: playerAt(game, origin, 0) },
    rng,
  );
  assert.equal(dead.status, 'dead');
  assert.equal(dead.deathReason, 'shade');
}

{
  let game = createGame({ origin, nowMs: 0, seedMode: true, rng });
  game = { ...game, radiusM: DEATH_RADIUS_M + 1 };
  const dead = step(game, { seconds: 2, speedMps: 0 });
  assert.equal(dead.status, 'dead');
  assert.equal(dead.deathReason, 'ember');
}

{
  let game = createGame({ origin, nowMs: 0, seedMode: true, rng });
  const shadePos = destination(origin, 45, 60);
  game = {
    ...game,
    status: 'running',
    shades: [{ id: 7, pos: shadePos }],
    flares: 3,
  };
  const before = haversineMeters(origin, shadePos);
  const after = throwFlare(game, 7);
  const d = haversineMeters(origin, after.shades[0].pos);
  assert.equal(after.flares, 2);
  assert.ok(d > before, 'flare knocks shade outward');
  assert.ok(after.radiusM > game.radiusM);
}

{
  let game = createGame({ origin, nowMs: 0, seedMode: true, rng });
  game = {
    ...game,
    blazeCharge: 1,
    radiusM: 40,
    status: 'running',
    shades: [{ id: 1, pos: destination(origin, 10, 40) }],
  };
  const blazed = igniteBlaze(game);
  assert.equal(blazed.blazeCharge, 0);
  assert.equal(blazed.radiusM, 155);
  assert.ok(haversineMeters(origin, blazed.shades[0].pos) > 100);
}

{
  let game = createGame({ origin, nowMs: 0, seedMode: true, rng });
  const oil = game.items.find((i) => i.type === 'oil');
  assert.ok(oil);
  game = { ...game, items: [oil], lamps: [] };
  const picked = tick(
    game,
    {
      nowMs: 10,
      dt: 0.1,
      player: playerAt(game, oil.pos, 1),
    },
    rng,
  );
  assert.ok(picked.radiusM >= Math.min(MAX_RADIUS_M, START_RADIUS_M + 20));
}

{
  const game = createGame({ origin, nowMs: 0, seedMode: true, rng });
  const moved = destination(origin, 0, 12);
  const next = tick(
    game,
    {
      nowMs: 100,
      dt: 0.1,
      player: { pos: moved, heading: 0, speedMps: 3 },
    },
    rng,
  );
  assert.ok(next.distanceM > 10 && next.distanceM < 14);
  assert.ok(next.blazeCharge > 0);
  assert.equal(nearestShadeMeters(next), null);
}

{
  let game = createGame({ origin, nowMs: 0, seedMode: true, rng });
  let pos = origin;
  let now = 0;
  for (let i = 0; i < 180; i += 1) {
    now += 100;
    pos = destination(pos, 0, 3.4 * 0.1);
    game = tick(
      game,
      { nowMs: now, dt: 0.1, player: { pos, heading: 0, speedMps: 3.4 } },
      rng,
    );
  }
  assert.equal(game.status, 'running', 'warmup then chase');
  assert.ok(game.shades.length >= 4);
  assert.ok(game.distanceM > 50);
  const charged = game.blazeCharge;
  assert.ok(charged > 0);

  const firstShade = game.shades[0];
  assert.ok(firstShade);
  game = throwFlare(game, firstShade.id);
  assert.equal(game.flares, FLARE_START - 1);

  if (game.blazeCharge >= 1) {
    game = igniteBlaze(game);
    assert.equal(game.blazeCharge, 0);
  }

  for (let i = 0; i < 250 && game.status !== 'dead'; i += 1) {
    now += 100;
    game = tick(
      game,
      { nowMs: now, dt: 0.1, player: { pos, heading: 0, speedMps: 0 } },
      rng,
    );
  }
  assert.equal(game.status, 'dead', 'standing still extinguishes the run');
}

console.log('ember engine tests passed');
