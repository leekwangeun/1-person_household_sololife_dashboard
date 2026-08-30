import type { Loadout, UpgradeCard, UpgradeId } from './types';

export const EMPTY_LOADOUT: Loadout = {
  pulse: 1,
  orbit: 0,
  nova: 0,
  magnet: 0,
  haste: 0,
  armor: 0,
  greed: 0,
  rail: false,
  halo: false,
  supernova: false,
};

const COPY: Record<
  UpgradeId,
  { title: string; body: string; tag: string; max: number }
> = {
  pulse: {
    title: 'PULSE',
    body: '전방 연사. 3스택이면 RAIL로 진화해 관통한다.',
    tag: 'WEAPON',
    max: 3,
  },
  orbit: {
    title: 'ORBIT',
    body: '몸 주위를 도는 칼날. 3스택이면 HALO.',
    tag: 'WEAPON',
    max: 3,
  },
  nova: {
    title: 'NOVA',
    body: '주기적으로 주변을 폭파. 3스택이면 SUPERNOVA.',
    tag: 'WEAPON',
    max: 3,
  },
  magnet: {
    title: 'MAGNET',
    body: '경험치 자석 반경이 커진다. 달리면 더 빨아들인다.',
    tag: 'PASSIVE',
    max: 5,
  },
  haste: {
    title: 'HASTE',
    body: '공속 증가. 달릴수록 연사가 미친다.',
    tag: 'PASSIVE',
    max: 5,
  },
  armor: {
    title: 'ARMOR',
    body: '피격 감소 + 최대 체력.',
    tag: 'PASSIVE',
    max: 5,
  },
  greed: {
    title: 'GREED',
    body: '처치 경험치와 콤보 보너스가 커진다.',
    tag: 'PASSIVE',
    max: 5,
  },
};

export function rankOf(loadout: Loadout, id: UpgradeId): number {
  return loadout[id];
}

export function canTake(loadout: Loadout, id: UpgradeId): boolean {
  const rank = rankOf(loadout, id);
  if (id === 'pulse' && loadout.rail) return false;
  if (id === 'orbit' && loadout.halo) return false;
  if (id === 'nova' && loadout.supernova) return false;
  return rank < COPY[id].max;
}

export function applyUpgrade(loadout: Loadout, id: UpgradeId): Loadout {
  const next = { ...loadout };
  if (id === 'pulse') next.pulse += 1;
  if (id === 'orbit') next.orbit += 1;
  if (id === 'nova') next.nova += 1;
  if (id === 'magnet') next.magnet += 1;
  if (id === 'haste') next.haste += 1;
  if (id === 'armor') next.armor += 1;
  if (id === 'greed') next.greed += 1;
  if (next.pulse >= 3) next.rail = true;
  if (next.orbit >= 3) next.halo = true;
  if (next.nova >= 3) next.supernova = true;
  return next;
}

export function cardFor(id: UpgradeId, loadout: Loadout): UpgradeCard {
  const meta = COPY[id];
  const nextRank = rankOf(loadout, id) + 1;
  const evo =
    (id === 'pulse' && nextRank >= 3) ||
    (id === 'orbit' && nextRank >= 3) ||
    (id === 'nova' && nextRank >= 3);
  return {
    id,
    title: evo ? `EVOLVE ${meta.title}` : meta.title,
    body: evo ? `${meta.body} 지금 진화!` : `${meta.body}  (${nextRank}/${meta.max})`,
    tag: evo ? 'EVOLVE' : meta.tag,
  };
}

export function rollCards(loadout: Loadout, rng: () => number): UpgradeCard[] {
  const pool: UpgradeId[] = (
    ['pulse', 'orbit', 'nova', 'magnet', 'haste', 'armor', 'greed'] as UpgradeId[]
  ).filter((id) => canTake(loadout, id));
  if (pool.length === 0) return [];
  const picked: UpgradeId[] = [];
  const bag = [...pool];
  while (picked.length < 3 && bag.length > 0) {
    const i = Math.floor(rng() * bag.length);
    picked.push(bag.splice(i, 1)[0]);
  }
  return picked.map((id) => cardFor(id, loadout));
}
