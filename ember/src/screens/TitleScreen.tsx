import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';

type Props = {
  seedMode: boolean;
  onToggleSeed: () => void;
  onStart: () => void;
  bestTime: string | null;
  bestDistance: string | null;
};

export function TitleScreen({
  seedMode,
  onToggleSeed,
  onStart,
  bestTime,
  bestDistance,
}: Props) {
  return (
    <View style={styles.root}>
      <View style={styles.glow} />
      <Text style={styles.kicker}>GPS NIGHT RUN</Text>
      <Text style={styles.title}>불씨</Text>
      <Text style={styles.english}>EMBER</Text>
      <Text style={styles.tag}>
        달리면 빛이 커진다.{'\n'}멈추면 어둠이 그늘을 밀어 넣는다.
      </Text>

      <View style={styles.rules}>
        <Rule n="01" text="준비 시간이 끝나면 그늘이 빛 가장자리에 붙습니다." />
        <Rule n="02" text="가로등과 기름으로 불을 키우고, 플레어 3발로 그늘을 밀어냅니다." />
        <Rule n="03" text="달린 거리로 BLAZE를 충전하면 한순간에 밤을 태웁니다." />
      </View>

      {bestTime ? (
        <Text style={styles.best}>
          BEST  {bestTime}  ·  {bestDistance}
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
    paddingHorizontal: 28,
    paddingTop: 88,
  },
  glow: {
    position: 'absolute',
    top: 40,
    left: 40,
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: colors.glow,
  },
  kicker: {
    color: colors.amber,
    letterSpacing: 3,
    fontSize: 12,
    fontWeight: '700',
  },
  title: {
    color: colors.ink,
    fontSize: 64,
    fontWeight: '800',
    marginTop: 8,
    letterSpacing: -1,
  },
  english: {
    color: colors.amberDeep,
    fontSize: 16,
    letterSpacing: 8,
    marginTop: -6,
    fontWeight: '700',
  },
  tag: {
    color: colors.ink,
    fontSize: 18,
    lineHeight: 28,
    marginTop: 28,
    fontWeight: '500',
  },
  rules: {
    marginTop: 36,
    gap: 14,
  },
  rule: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start',
  },
  ruleN: {
    color: colors.amber,
    fontSize: 12,
    fontWeight: '800',
    width: 28,
    paddingTop: 2,
  },
  ruleText: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
    flex: 1,
  },
  best: {
    color: colors.teal,
    marginTop: 28,
    fontSize: 13,
    letterSpacing: 0.6,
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
  seedBtn: {
    marginTop: 14,
    marginBottom: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: colors.muted,
  },
  dotOn: {
    backgroundColor: colors.wick,
    borderColor: colors.wick,
  },
  seedText: {
    color: colors.muted,
    fontSize: 13,
  },
});