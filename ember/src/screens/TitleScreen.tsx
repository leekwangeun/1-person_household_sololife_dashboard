import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';

type Props = {
  seedMode: boolean;
  onToggleSeed: () => void;
  onStart: () => void;
  bestKills: string | null;
  bestTime: string | null;
};

export function TitleScreen({
  seedMode,
  onToggleSeed,
  onStart,
  bestKills,
  bestTime,
}: Props) {
  return (
    <View style={styles.root}>
      <View style={styles.glowA} />
      <View style={styles.glowB} />
      <Text style={styles.kicker}>GPS HOARD SURVIVOR</Text>
      <Text style={styles.title}>펄스런</Text>
      <Text style={styles.en}>PULSE RUN</Text>
      <Text style={styles.tag}>
        달리면 무기가 쏟아진다.{'\n'}멈추면 적이 밀려온다.
      </Text>

      <View style={styles.rules}>
        <Rule n="01" text="자동 사격. 조준은 달린 방향, 공속은 속도." />
        <Rule n="02" text="처치 → 오브 → 레벨업 3택1. 같은 무기 3스택이면 진화." />
        <Rule n="03" text="15분 생존하면 클리어. 콤보가 터질수록 경험치가 미친다." />
      </View>

      {bestKills ? (
        <Text style={styles.best}>
          BEST  {bestKills} KILLS  ·  {bestTime}
        </Text>
      ) : null}

      <Pressable onPress={onStart} style={styles.cta}>
        <Text style={styles.ctaText}>런 시작</Text>
      </Pressable>
      <Pressable onPress={onToggleSeed} style={styles.seedBtn}>
        <View style={[styles.dot, seedMode && styles.dotOn]} />
        <Text style={styles.seedText}>
          {seedMode ? '시드 모드 (실내 · 맵 탭으로 이동)' : 'GPS 모드 (아이폰 실외)'}
        </Text>
      </Pressable>
    </View>
  );
}

function Rule({ n, text }: { n: string; text: string }) {
  return (
    <View style={styles.rule}>
      <Text style={styles.ruleN}>{n}</Text>
      <Text style={styles.ruleText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
    paddingHorizontal: 26,
    paddingTop: 84,
  },
  glowA: {
    position: 'absolute',
    top: 30,
    left: -20,
    width: 240,
    height: 240,
    borderRadius: 120,
    backgroundColor: 'rgba(255,61,138,0.22)',
  },
  glowB: {
    position: 'absolute',
    top: 90,
    right: -40,
    width: 200,
    height: 200,
    borderRadius: 100,
    backgroundColor: 'rgba(61,240,255,0.16)',
  },
  kicker: {
    color: colors.cyan,
    letterSpacing: 3,
    fontSize: 11,
    fontWeight: '800',
  },
  title: {
    color: colors.ink,
    fontSize: 60,
    fontWeight: '900',
    marginTop: 6,
    letterSpacing: -1,
  },
  en: {
    color: colors.magenta,
    fontSize: 16,
    letterSpacing: 8,
    fontWeight: '800',
    marginTop: -4,
  },
  tag: {
    color: colors.ink,
    fontSize: 18,
    lineHeight: 28,
    marginTop: 24,
    fontWeight: '600',
  },
  rules: {
    marginTop: 32,
    gap: 12,
  },
  rule: {
    flexDirection: 'row',
    gap: 12,
  },
  ruleN: {
    color: colors.gold,
    fontWeight: '900',
    width: 28,
    paddingTop: 2,
  },
  ruleText: {
    color: colors.muted,
    flex: 1,
    lineHeight: 20,
    fontSize: 14,
  },
  best: {
    color: colors.gold,
    marginTop: 28,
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
    fontSize: 18,
    fontWeight: '900',
  },
  seedBtn: {
    marginTop: 12,
    marginBottom: 32,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: colors.muted,
  },
  dotOn: {
    backgroundColor: colors.cyan,
    borderColor: colors.cyan,
  },
  seedText: {
    color: colors.muted,
    fontSize: 13,
  },
});
