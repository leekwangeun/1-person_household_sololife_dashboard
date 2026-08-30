import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';
import { formatClock, formatDistance, formatKills } from '../game/format';

type Props = {
  won: boolean;
  timeMs: number;
  distanceM: number;
  kills: number;
  level: number;
  bestCombo: number;
  onAgain: () => void;
  onTitle: () => void;
};

export function ResultScreen({
  won,
  timeMs,
  distanceM,
  kills,
  level,
  bestCombo,
  onAgain,
  onTitle,
}: Props) {
  return (
    <View style={styles.root}>
      <Text style={[styles.kicker, won && styles.winKicker]}>
        {won ? '15:00 CLEAR' : 'RUN OVER'}
      </Text>
      <Text style={styles.title}>{won ? '폭파 완료' : '밀렸다'}</Text>
      <Text style={styles.copy}>
        {won ? '한 판이 터졌다. 다음엔 다른 빌드.' : '멈추면 밀린다. 다시 달려.'}
      </Text>

      <View style={styles.grid}>
        <Cell label="KILLS" value={formatKills(kills)} />
        <Cell label="TIME" value={formatClock(timeMs)} />
        <Cell label="LV" value={String(level)} />
        <Cell label="COMBO" value={`x${bestCombo}`} />
      </View>
      <Text style={styles.dist}>{formatDistance(distanceM)}</Text>

      <Pressable onPress={onAgain} style={styles.cta}>
        <Text style={styles.ctaText}>한 판 더</Text>
      </Pressable>
      <Pressable onPress={onTitle} style={styles.ghost}>
        <Text style={styles.ghostText}>타이틀로</Text>
      </Pressable>
    </View>
  );
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.cell}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
    paddingHorizontal: 26,
    paddingTop: 100,
  },
  kicker: {
    color: colors.danger,
    letterSpacing: 3,
    fontWeight: '800',
  },
  winKicker: {
    color: colors.gold,
  },
  title: {
    color: colors.ink,
    fontSize: 44,
    fontWeight: '900',
    marginTop: 6,
  },
  copy: {
    color: colors.muted,
    marginTop: 10,
    fontSize: 16,
  },
  grid: {
    marginTop: 40,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  cell: {
    width: '47%',
    backgroundColor: '#121428',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(61,240,255,0.16)',
  },
  label: {
    color: colors.muted,
    letterSpacing: 1.4,
    fontSize: 11,
    fontWeight: '800',
  },
  value: {
    color: colors.ink,
    fontSize: 28,
    fontWeight: '900',
    marginTop: 6,
  },
  dist: {
    color: colors.cyan,
    marginTop: 16,
    fontWeight: '800',
  },
  cta: {
    marginTop: 'auto',
    backgroundColor: colors.magenta,
    borderRadius: 18,
    paddingVertical: 18,
    alignItems: 'center',
  },
  ctaText: {
    color: colors.ink,
    fontWeight: '900',
    fontSize: 18,
  },
  ghost: {
    marginTop: 12,
    marginBottom: 32,
    alignItems: 'center',
    paddingVertical: 12,
  },
  ghostText: {
    color: colors.muted,
  },
});
