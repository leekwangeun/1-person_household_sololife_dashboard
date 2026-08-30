import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';
import { formatClock, formatDistance } from '../game/format';
import type { DeathReason } from '../game/types';

type Props = {
  timeMs: number;
  distanceM: number;
  reason: DeathReason | null;
  onAgain: () => void;
  onTitle: () => void;
};

export function ResultScreen({ timeMs, distanceM, reason, onAgain, onTitle }: Props) {
  const copy =
    reason === 'shade'
      ? '그늘이 빛보다 먼저 닿았습니다.'
      : '불씨가 사그라들었습니다.';

  return (
    <View style={styles.root}>
      <Text style={styles.kicker}>RUN OVER</Text>
      <Text style={styles.title}>꺼졌다</Text>
      <Text style={styles.copy}>{copy}</Text>

      <View style={styles.stats}>
        <View style={styles.stat}>
          <Text style={styles.label}>TIME</Text>
          <Text style={styles.value}>{formatClock(timeMs)}</Text>
        </View>
        <View style={styles.stat}>
          <Text style={styles.label}>DISTANCE</Text>
          <Text style={styles.value}>{formatDistance(distanceM)}</Text>
        </View>
      </View>

      <Pressable onPress={onAgain} style={styles.cta}>
        <Text style={styles.ctaText}>다시 달린다</Text>
      </Pressable>
      <Pressable onPress={onTitle} style={styles.ghost}>
        <Text style={styles.ghostText}>타이틀로</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
    paddingHorizontal: 28,
    paddingTop: 110,
  },
  kicker: {
    color: colors.danger,
    letterSpacing: 3,
    fontSize: 12,
    fontWeight: '700',
  },
  title: {
    color: colors.ink,
    fontSize: 48,
    fontWeight: '800',
    marginTop: 8,
  },
  copy: {
    color: colors.muted,
    fontSize: 16,
    marginTop: 12,
  },
  stats: {
    marginTop: 48,
    flexDirection: 'row',
    gap: 12,
  },
  stat: {
    flex: 1,
    backgroundColor: '#12141B',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
  },
  label: {
    color: colors.muted,
    fontSize: 11,
    letterSpacing: 1.4,
  },
  value: {
    color: colors.ink,
    fontSize: 28,
    fontWeight: '800',
    marginTop: 8,
  },
  cta: {
    marginTop: 'auto',
    backgroundColor: colors.amber,
    borderRadius: 18,
    paddingVertical: 18,
    alignItems: 'center',
  },
  ctaText: {
    color: '#1A1204',
    fontSize: 18,
    fontWeight: '800',
  },
  ghost: {
    marginTop: 12,
    marginBottom: 36,
    paddingVertical: 14,
    alignItems: 'center',
  },
  ghostText: {
    color: colors.muted,
    fontSize: 15,
  },
});