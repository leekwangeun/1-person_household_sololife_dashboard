import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';
import { formatClock, formatDistance, formatKills } from '../game/format';
import { RUN_MS } from '../game/config';
import type { GameState } from '../game/types';

type Props = {
  state: GameState;
  onRecenter: () => void;
};

export function Hud({ state, onRecenter }: Props) {
  const xpPct = Math.min(1, state.xp / Math.max(1, state.xpToLevel));
  const hpPct = Math.min(1, state.hp / Math.max(1, state.maxHp));
  const remain = Math.max(0, RUN_MS - state.elapsedMs);
  const weapons = [
    state.loadout.rail ? 'RAIL' : `PULSE ${state.loadout.pulse}`,
    state.loadout.halo
      ? 'HALO'
      : state.loadout.orbit
        ? `ORBIT ${state.loadout.orbit}`
        : null,
    state.loadout.supernova
      ? 'SUPERNOVA'
      : state.loadout.nova
        ? `NOVA ${state.loadout.nova}`
        : null,
  ].filter(Boolean) as string[];

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <View style={styles.xpTrack}>
        <View style={[styles.xpFill, { width: `${xpPct * 100}%` }]} />
      </View>

      <View style={styles.top}>
        <Stat label="TIME" value={formatClock(remain)} />
        <Stat label="KILLS" value={formatKills(state.kills)} hot />
        <Stat label="LV" value={String(state.level)} />
      </View>

      <View style={styles.hpRow}>
        <View style={styles.hpTrack}>
          <View style={[styles.hpFill, { width: `${hpPct * 100}%` }]} />
        </View>
        <Text style={styles.dist}>{formatDistance(state.distanceM)}</Text>
      </View>

      {state.combo >= 2 ? (
        <View style={styles.combo}>
          <Text style={styles.comboN}>x{state.combo}</Text>
          <Text style={styles.comboL}>COMBO</Text>
        </View>
      ) : null}

      <View style={styles.weapons}>
        {weapons.map((w) => (
          <View key={w} style={styles.chip}>
            <Text style={styles.chipText}>{w}</Text>
          </View>
        ))}
      </View>

      <Pressable onPress={onRecenter} style={styles.recenter}>
        <View style={styles.dot} />
      </Pressable>

      {state.seedMode ? (
        <Text style={styles.seed}>시드 · 맵을 탭하면 그쪽으로 달린다</Text>
      ) : null}
    </View>
  );
}

function Stat({
  label,
  value,
  hot,
}: {
  label: string;
  value: string;
  hot?: boolean;
}) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, hot && styles.hot]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  xpTrack: {
    height: 6,
    backgroundColor: 'rgba(61,240,255,0.15)',
    marginTop: 52,
  },
  xpFill: {
    height: '100%',
    backgroundColor: colors.cyan,
  },
  top: {
    marginHorizontal: 12,
    marginTop: 8,
    flexDirection: 'row',
    backgroundColor: colors.bgRaised,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(61,240,255,0.18)',
    overflow: 'hidden',
  },
  stat: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
  },
  statLabel: {
    color: colors.muted,
    fontSize: 10,
    letterSpacing: 1.6,
    fontWeight: '800',
  },
  statValue: {
    color: colors.ink,
    fontSize: 20,
    fontWeight: '900',
    marginTop: 1,
  },
  hot: {
    color: colors.magenta,
  },
  hpRow: {
    marginHorizontal: 12,
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  hpTrack: {
    flex: 1,
    height: 10,
    borderRadius: 6,
    backgroundColor: 'rgba(255,61,138,0.18)',
    overflow: 'hidden',
  },
  hpFill: {
    height: '100%',
    backgroundColor: colors.magenta,
  },
  dist: {
    color: colors.ink,
    fontWeight: '800',
    fontSize: 12,
    minWidth: 64,
    textAlign: 'right',
  },
  combo: {
    position: 'absolute',
    right: 16,
    top: 168,
    alignItems: 'flex-end',
  },
  comboN: {
    color: colors.gold,
    fontSize: 42,
    fontWeight: '900',
    lineHeight: 44,
  },
  comboL: {
    color: colors.gold,
    letterSpacing: 2,
    fontWeight: '800',
    fontSize: 11,
  },
  weapons: {
    position: 'absolute',
    left: 12,
    bottom: 36,
    gap: 6,
  },
  chip: {
    backgroundColor: 'rgba(8,10,22,0.78)',
    borderColor: colors.cyan,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
    alignSelf: 'flex-start',
  },
  chipText: {
    color: colors.cyan,
    fontWeight: '800',
    fontSize: 11,
    letterSpacing: 1,
  },
  recenter: {
    position: 'absolute',
    right: 16,
    bottom: 40,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.bgRaised,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.cyan,
  },
  seed: {
    position: 'absolute',
    left: 12,
    right: 70,
    bottom: 88,
    color: colors.gold,
    fontSize: 12,
    fontWeight: '700',
  },
});
