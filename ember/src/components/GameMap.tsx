import type { RefObject } from 'react';
import MapView, { Circle, Marker } from 'react-native-maps';
import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';
import { HALO_RADIUS_M, ORBIT_RADIUS_M } from '../game/config';
import type { GameState, LatLng } from '../game/types';

type Props = {
  mapRef: RefObject<MapView | null>;
  state: GameState;
  onPan: () => void;
  onPressMap: (pos: LatLng) => void;
};

function enemyColor(kind: GameState['enemies'][number]['kind']): string {
  if (kind === 'boss') return colors.gold;
  if (kind === 'elite') return colors.magenta;
  if (kind === 'tank') return '#9B7CFF';
  if (kind === 'runner') return colors.lime;
  return colors.cyan;
}

export function GameMap({ mapRef, state, onPan, onPressMap }: Props) {
  const { player, enemies, projectiles, orbs, bursts, floats, loadout } = state;
  const orbitR = loadout.halo
    ? HALO_RADIUS_M
    : loadout.orbit > 0
      ? ORBIT_RADIUS_M + loadout.orbit * 2
      : 0;

  return (
    <MapView
      ref={mapRef}
      style={StyleSheet.absoluteFill}
      initialRegion={{
        latitude: player.pos.lat,
        longitude: player.pos.lng,
        latitudeDelta: 0.0065,
        longitudeDelta: 0.0065,
      }}
      mapType="mutedStandard"
      userInterfaceStyle="dark"
      showsCompass={false}
      showsPointsOfInterests={false}
      rotateEnabled
      pitchEnabled={false}
      onPanDrag={onPan}
      onPress={(e) => {
        onPressMap({
          lat: e.nativeEvent.coordinate.latitude,
          lng: e.nativeEvent.coordinate.longitude,
        });
      }}
    >
      {orbitR > 0 ? (
        <Circle
          center={{ latitude: player.pos.lat, longitude: player.pos.lng }}
          radius={orbitR}
          fillColor="rgba(255, 61, 138, 0.12)"
          strokeColor="rgba(255, 61, 138, 0.85)"
          strokeWidth={2}
        />
      ) : null}

      {bursts.map((b) => (
        <Circle
          key={`b-${b.id}`}
          center={{ latitude: b.pos.lat, longitude: b.pos.lng }}
          radius={b.kind === 'boss' || b.kind === 'evo' ? 28 : 12}
          fillColor={
            b.kind === 'boss' || b.kind === 'evo'
              ? 'rgba(255, 225, 74, 0.35)'
              : 'rgba(61, 240, 255, 0.28)'
          }
          strokeColor="transparent"
        />
      ))}

      {orbs.slice(-24).map((orb) => (
        <Circle
          key={`o-${orb.id}`}
          center={{ latitude: orb.pos.lat, longitude: orb.pos.lng }}
          radius={3}
          fillColor={colors.gold}
          strokeColor="transparent"
        />
      ))}

      {projectiles.slice(-28).map((p) => (
        <Circle
          key={`p-${p.id}`}
          center={{ latitude: p.pos.lat, longitude: p.pos.lng }}
          radius={p.kind === 'rail' ? 6 : 3.5}
          fillColor={p.kind === 'rail' ? colors.gold : colors.cyan}
          strokeColor="transparent"
        />
      ))}

      {enemies.map((e) => (
        <Marker
          key={`e-${e.id}`}
          coordinate={{ latitude: e.pos.lat, longitude: e.pos.lng }}
          anchor={{ x: 0.5, y: 0.5 }}
        >
          <View
            style={[
              styles.enemy,
              {
                backgroundColor: enemyColor(e.kind),
                width: e.kind === 'boss' ? 26 : e.kind === 'elite' ? 20 : 14,
                height: e.kind === 'boss' ? 26 : e.kind === 'elite' ? 20 : 14,
                borderRadius: e.kind === 'boss' ? 6 : 10,
              },
            ]}
          />
        </Marker>
      ))}

      {floats.map((f) => (
        <Marker
          key={`f-${f.id}`}
          coordinate={{ latitude: f.pos.lat, longitude: f.pos.lng }}
          anchor={{ x: 0.5, y: 1 }}
        >
          <Text style={styles.float}>{f.text}</Text>
        </Marker>
      ))}

      <Marker
        coordinate={{ latitude: player.pos.lat, longitude: player.pos.lng }}
        anchor={{ x: 0.5, y: 0.5 }}
        flat
        rotation={player.heading}
      >
        <View style={styles.player}>
          <View style={styles.chevron} />
        </View>
      </Marker>
    </MapView>
  );
}

const styles = StyleSheet.create({
  player: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chevron: {
    width: 0,
    height: 0,
    borderLeftWidth: 8,
    borderRightWidth: 8,
    borderBottomWidth: 18,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderBottomColor: colors.ink,
  },
  enemy: {
    borderWidth: 1,
    borderColor: '#05060C',
  },
  float: {
    color: colors.gold,
    fontWeight: '900',
    fontSize: 13,
    textShadowColor: '#000',
    textShadowRadius: 4,
  },
});
