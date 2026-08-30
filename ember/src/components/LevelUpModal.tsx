import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';
import type { UpgradeCard, UpgradeId } from '../game/types';

type Props = {
  cards: UpgradeCard[];
  level: number;
  onPick: (id: UpgradeId) => void;
};

export function LevelUpModal({ cards, level, onPick }: Props) {
  return (
    <View style={styles.wrap}>
      <Text style={styles.kicker}>LEVEL {level}</Text>
      <Text style={styles.title}>POWER UP</Text>
      <Text style={styles.sub}>하나를 집어 빌드를 터뜨리세요</Text>
      <View style={styles.row}>
        {cards.map((card) => (
          <Pressable
            key={card.id}
            onPress={() => onPick(card.id)}
            style={[styles.card, card.tag === 'EVOLVE' && styles.evo]}
          >
            <Text style={styles.tag}>{card.tag}</Text>
            <Text style={styles.name}>{card.title}</Text>
            <Text style={styles.body}>{card.body}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(5,6,12,0.72)',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  kicker: {
    color: colors.cyan,
    textAlign: 'center',
    letterSpacing: 3,
    fontWeight: '800',
  },
  title: {
    color: colors.ink,
    textAlign: 'center',
    fontSize: 36,
    fontWeight: '900',
    marginTop: 4,
  },
  sub: {
    color: colors.muted,
    textAlign: 'center',
    marginBottom: 18,
    marginTop: 4,
  },
  row: {
    gap: 10,
  },
  card: {
    backgroundColor: '#121428',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(61,240,255,0.35)',
  },
  evo: {
    borderColor: colors.gold,
    backgroundColor: '#2A2208',
  },
  tag: {
    color: colors.magenta,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  name: {
    color: colors.ink,
    fontSize: 20,
    fontWeight: '900',
    marginTop: 4,
  },
  body: {
    color: colors.muted,
    marginTop: 6,
    lineHeight: 18,
  },
});
