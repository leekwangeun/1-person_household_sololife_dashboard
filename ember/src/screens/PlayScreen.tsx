import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import MapView from 'react-native-maps';
import * as Haptics from 'expo-haptics';
import { GameMap } from '../components/GameMap';
import { Hud } from '../components/Hud';
import { useGameEngine } from '../hooks/useGameEngine';
import { colors } from '../theme';
import type { GameState } from '../game/types';

type Props = {
  seedMode: boolean;
  onEnded: (state: GameState) => void;
};

export function PlayScreen({ seedMode, onEnded }: Props) {
  const mapRef = useRef<MapView>(null);
  const {
    state,
    follow,
    setFollow,
    nearestM,
    start,
    setSeedTarget,
    flare,
    blaze,
  } = useGameEngine(seedMode);
  const endedRef = useRef(false);

  useEffect(() => {
    start().catch(() => undefined);
  }, [start]);

  useEffect(() => {
    if (!state || !follow) return;
    mapRef.current?.animateToRegion(
      {
        latitude: state.player.pos.lat,
        longitude: state.player.pos.lng,
        latitudeDelta: 0.012,
        longitudeDelta: 0.012,
      },
      280,
    );
  }, [follow, state?.player.pos.lat, state?.player.pos.lng]);

  useEffect(() => {
    if (!state || state.status !== 'dead' || endedRef.current) return;
    endedRef.current = true;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
      () => undefined,
    );
    const t = setTimeout(() => onEnded(state), 700);
    return () => clearTimeout(t);
  }, [state, onEnded]);

  if (!state) {
    return <View style={styles.boot} />;
  }

  return (
    <View style={styles.root}>
      <GameMap
        mapRef={mapRef}
        state={state}
        onPan={() => setFollow(false)}
        onPressMap={setSeedTarget}
        onShadePress={(id) => {
          const ok = flare(id);
          if (ok) {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
              () => undefined,
            );
          } else {
            Haptics.notificationAsync(
              Haptics.NotificationFeedbackType.Warning,
            ).catch(() => undefined);
          }
        }}
      />
      <Hud
        state={state}
        nearestM={nearestM}
        onBlaze={() => {
          const ok = blaze();
          if (ok) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
              () => undefined,
            );
          }
        }}
        onRecenter={() => setFollow(true)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  boot: {
    flex: 1,
    backgroundColor: colors.bg,
  },
});