import assert from 'node:assert/strict';
import { BASE_HP, PULSE_RANGE_M, RUN_MS, XP_LEVEL_BASE } from './config';
import { createGame, pickUpgrade, tick } from './engine';
import { destination, haversineMeters } from './geo';
import type { GameState, Player } from './types';

const origin = { lat: 37.5665, lng: 126.978 };
let seq = 0;
const rng = () => {
  seq += 1;
  return (seq % 10) / 10;
};

function playerOf(state: GameState, extra: Partial<Player> = {}): Player {
  return { pos: { ...state.player.pos }, heading: 0, speedMps: 3.4, ...extra };
}

function step(state: GameState, seconds: number, speed = 3.4): GameState {
  let next = state;
  const dt = 0.05;
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i += 1) {
    if (next.status !== 'running') break;
    const nowMs = (i + 1) * 50;
    const pos = destination(next.player.pos, 0, speed * dt);
    next = tick(next, { nowMs, dt, player: playerOf(next, { pos, speedMps: speed, heading: 0 }) }, rng);
  }
  return next;
}

{
  const a = { lat: 37, lng: 127 };
  const b = { lat: 38, lng: 127 };
  assert.ok(Math.abs(haversineMeters(a, b) - 111_195) < 200);
}

{
  const game = createGame({ origin, nowMs: 0, seedMode: true, rng });
  assert.equal(game.status, 'running');
  assert.equal(game.hp, BASE_HP);
  assert.equal(game.loadout.pulse, 1);
  assert.ok(game.enemies.length >= 8);
}

{
  seq = 0;
  const game = createGame({ origin, nowMs: 0, seedMode: true, rng });
  const after = step(game, 4, 3.4);
  assert.ok(after.kills > 0, `expected kills, got ${after.kills}`);
  assert.ok(after.projectiles.length > 0 || after.kills > 0);
  assert.ok(after.combo >= 1);
}

{
  seq = 0;
  let game = createGame({ origin, nowMs: 0, seedMode: true, rng });
  game = { ...game, xp: XP_LEVEL_BASE, xpToLevel: XP_LEVEL_BASE, enemies: [], orbs: [] };
  game = tick(
    game,
    { nowMs: 100, dt: 0.05, player: playerOf(game) },
    rng,
  );
  assert.equal(game.status, 'levelup');
  assert.equal(game.cards.length, 3);
  const id = game.cards[0].id;
  const picked = pickUpgrade(game, id);
  assert.equal(picked.status, 'running');
  assert.ok(picked.loadout[id] >= 1);
}

{
  seq = 0;
  let game = createGame({ origin, nowMs: 0, seedMode: true, rng });
  game = {
    ...game,
    loadout: { ...game.loadout, pulse: 2 },
    status: 'levelup',
    cards: [{ id: 'pulse', title: 'PULSE', body: '', tag: 'WEAPON' }],
  };
  const evo = pickUpgrade(game, 'pulse');
  assert.equal(evo.loadout.pulse, 3);
  assert.equal(evo.loadout.rail, true);
  assert.equal(evo.lastJuice?.type, 'evo');
}

{
  seq = 0;
  let game = createGame({ origin, nowMs: 0, seedMode: true, rng });
  game = {
    ...game,
    elapsedMs: RUN_MS - 40,
    enemies: [],
  };
  const won = tick(game, { nowMs: 100, dt: 0.08, player: playerOf(game) }, rng);
  assert.equal(won.status, 'won');
}

{
  seq = 0;
  let game = createGame({ origin, nowMs: 0, seedMode: true, rng });
  const foePos = destination(origin, 90, 8);
  game = {
    ...game,
    iFrameUntil: 0,
    enemies: [
      {
        id: 99,
        kind: 'tank',
        pos: foePos,
        hp: 40,
        maxHp: 40,
        speedMps: 0,
        xp: 5,
        radiusM: 10,
        contact: 80,
      },
    ],
  };
  const hit = tick(game, { nowMs: 50, dt: 0.05, player: playerOf(game, { speedMps: 0 }) }, rng);
  assert.ok(hit.hp < BASE_HP, 'contact should damage');
}

{
  seq = 0;
  let game = createGame({ origin, nowMs: 0, seedMode: true, rng });
  const near = destination(origin, 0, PULSE_RANGE_M - 10);
  game = {
    ...game,
    enemies: [
      {
        id: 1,
        kind: 'fodder',
        pos: near,
        hp: 8,
        maxHp: 8,
        speedMps: 0,
        xp: 3,
        radiusM: 8,
        contact: 4,
      },
    ],
    pulseCd: 0,
  };
  const fired = tick(game, { nowMs: 20, dt: 0.05, player: playerOf(game) }, rng);
  assert.ok(fired.projectiles.length >= 1, 'pulse should fire');
}

console.log('pulse run tests passed');
