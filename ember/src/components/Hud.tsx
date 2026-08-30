import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';
import { formatClock, formatDistance } from '../game/format';
import type { GameState } from '../game/types';

type Props = {
  state: GameState;
  nearestM: number | null;
  onBlaze: () => void;
  onRecenter: () => void;
};

export function Hud({ state, nearestM, onBlaze, onRecenter }: Props) {
  const warmupLeft = Math.max(0, state.warmupMs - state.elapsedMs);
  const lightLow = state.radiusM < 28;
  const blazeReady = state.blazeCharge >= 1;

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <View style={styles.top}>
        <Stat label="TIME" value={formatClock(state.elapsedMs)} />
        <Stat label="DISTANCE" value={formatDistance(state.distanceM)} />
        <Stat
          label={state.status === 'warmup' ? 'LIGHT' : 'NEAREST'}
          value={
            state.status === 'warmup' || nearestM == null
              ? `${Math.round(state.radiusM)} m`
              : `${Math.round(nearestM)} m`
          }
          warn={lightLow}
        />
      </View>

      <View style={styles.flares}>
        {[0, 1, 2].map((i) => (
          <View
            key={i}
            style={[styles.flare, i < state.flares ? styles.flareOn : styles.flareOff]}
          />
        ))}
        <Text style={styles.flareLabel}>FLARE</Text>
      </View>

      <Pressable
        onPress={onBlaze}
        style={[styles.blaze, blazeReady && styles.blazeReady]}
      >
        <View style={styles.blazeTrack}>
          <View style={[styles.blazeFill, { height: `${Math.round(state.blazeCharge * 100)}%` }]} />
        </View>
        <Text style={styles.blazeLabel}>{blazeReady ? 'BLAZE' : 'RUN'}</Text>
      </Pressable>

      <Pressable onPress={onRecenter} style={styles.recenter}>
        <View style={styles.recenterDot} />
      </Pressable>

      {state.status === 'warmup' ? (
        <View style={styles.banner}>
          <Text style={styles.bannerKicker}>EMBER IGNITING</Text>
          <Text style={styles.bannerText}>
            달리면 빛이 커진다  ·  어둠까지 {formatClock(warmupLeft)}
          </Text>
        </View>
      ) : (
        <View style={styles.hint}>
          <Text style={styles.hintText}>그늘을 탭해 플레어  ·  가로등에서 숨을 고르세요</Text>
        </View>
      )}

      {state.seedMode ? (
        <View style={styles.seed}>
          <Text style={styles.seedText}>시드 모드 · 지도를 탭하면 그쪽으로 달립니다</Text>
        </View>
      ) : null}
    </View>
  );
}

function Stat({
  label,
  value,
  warn,
}: {
  label: string;
  value: string;
  warn?: boolean;
}) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, warn && styles.warn]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  top: {
    marginTop: 54,
    marginHorizontal: 14,
    flexDirection: 'row',
    backgroundColor: colors.bgRaised,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    overflow: 'hidden',
  },
  stat: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
  },
  statLabel: {
    color: colors.muted,
    fontSize: 10,
    letterSpacing: 1.4,
    fontWeight: '700',
  },
  statValue: {
    color: colors.ink,
    fontSize: 18,
    fontWeight: '800',
    marginTop: 2,
  },
  warn: {
    color: colors.danger,
  },
  flares: {
    position: 'absolute',
    top: 122,
    right: 16,
    alignItems: 'flex-end',
    gap: 6,
  },
  flare: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1,
  },
  flareOn: {
    backgroundColor: colors.amber,
    borderColor: colors.lamp,
  },
  flareOff: {
    backgroundColor: 'transparent',
    borderColor: 'rgba(255,255,255,0.25)',
  },
  flareLabel: {
    color: colors.muted,
    fontSize: 9,
    letterSpacing: 1.2,
    marginTop: 2,
  },
  blaze: {
    position: 'absolute',
    right: 14,
    bottom: 120,
    alignItems: 'center',
    gap: 8,
  },
  blazeReady: {
    transform: [{ scale: 1.04 }],
  },
  blazeTrack: {
    width: 16,
    height: 168,
    borderRadius: 10,
    backgroundColor: 'rgba(10,12,16,0.7)',
    borderWidth: 1,
    borderColor: 'rgba(62, 224, 160, 0.35)',
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  blazeFill: {
    width: '100%',
    backgroundColor: colors.teal,
  },
  blazeLabel: {
    color: colors.teal,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.3,
  },
  recenter: {
    position: 'absolute',
    left: 16,
    bottom: 140,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.bgRaised,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  recenterDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.ink,
    borderWidth: 2,
    borderColor: colors.amber,
  },
  banner: {
    position: 'absolute',
    left: 16,
    right: 70,
    bottom: 36,
    backgroundColor: colors.bgRaised,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: 'rgba(245,185,66,0.25)',
  },
  bannerKicker: {
    color: colors.amber,
    fontSize: 10,
    letterSpacing: 1.6,
    fontWeight: '700',
  },
  bannerText: {
    color: colors.ink,
    fontSize: 14,
    marginTop: 4,
    fontWeight: '600',
  },
  hint: {
    position: 'absolute',
    left: 16,
    right: 70,
    bottom: 36,
    backgroundColor: 'rgba(7,8,12,0.55)',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  hintText: {
    color: colors.muted,
    fontSize: 12,
  },
  seed: {
    position: 'absolute',
    left: 16,
    right: 16,
    top: 118,
    alignItems: 'flex-start',
  },
  seedText: {
    color: colors.wick,
    fontSize: 11,
    backgroundColor: 'rgba(7,8,12,0.7)',
    overflow: 'hidden',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
});