import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import MapView from 'react-native-maps';
import * as Haptics from 'expo-haptics';
import { GameMap } from '../components/GameMap';
import { Hud } from '../components/Hud';
import { LevelUpModal } from '../components/LevelUpModal';
import { useGameEngine } from '../hooks/useGameEngine';
import { colors } from '../theme';
import type { GameState } from '../game/types';

type Props = {
  seedMode: boolean;
  onEnded: (state: GameState) => void;
};

export function PlayScreen({ seedMode, onEnded }: Props) {
  const mapRef = useRef<MapView>(null);
  const { state, follow, setFollow, start, setSeedTarget, choose } =
    useGameEngine(seedMode);
  const endedRef = useRef(false);
  const juiceRef = useRef(0);

  useEffect(() => {
    start().catch(() => undefined);
  }, [start]);

  useEffect(() => {
    if (!state || !follow) return;
    mapRef.current?.animateToRegion(
      {
        latitude: state.player.pos.lat,
        longitude: state.player.pos.lng,
        latitudeDelta: 0.0065,
        longitudeDelta: 0.0065,
      },
      180,
    );
  }, [follow, state?.player.pos.lat, state?.player.pos.lng]);

  useEffect(() => {
    if (!state || state.juiceSeq === juiceRef.current) return;
    juiceRef.current = state.juiceSeq;
    const j = state.lastJuice;
    if (!j) return;
    if (j.type === 'kill') {
      const style =
        j.combo >= 8 || j.elite
          ? Haptics.ImpactFeedbackStyle.Heavy
          : Haptics.ImpactFeedbackStyle.Light;
      Haptics.impactAsync(style).catch(() => undefined);
    } else if (j.type === 'evo' || j.type === 'boss' || j.type === 'win') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
        () => undefined,
      );
    } else if (j.type === 'level') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    } else if (j.type === 'hit') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(
        () => undefined,
      );
    }
  }, [state]);

  useEffect(() => {
    if (!state) return;
    if (state.status !== 'dead' && state.status !== 'won') return;
    if (endedRef.current) return;
    endedRef.current = true;
    const t = setTimeout(() => onEnded(state), 650);
    return () => clearTimeout(t);
  }, [state, onEnded]);

  if (!state) return <View style={styles.boot} />;

  return (
    <View style={styles.root}>
      <GameMap
        mapRef={mapRef}
        state={state}
        onPan={() => setFollow(false)}
        onPressMap={setSeedTarget}
      />
      <Hud state={state} onRecenter={() => setFollow(true)} />
      {state.status === 'levelup' ? (
        <LevelUpModal
          cards={state.cards}
          level={state.level}
          onPick={choose}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  boot: { flex: 1, backgroundColor: colors.bg },
});
