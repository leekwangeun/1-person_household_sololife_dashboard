import type { RefObject } from 'react';
import MapView, { Circle, Marker } from 'react-native-maps';
import { StyleSheet, View } from 'react-native';
import { colors } from '../theme';
import type { GameState, LatLng } from '../game/types';
import { LAMP_RANGE_M } from '../game/config';

type Props = {
  mapRef: RefObject<MapView | null>;
  state: GameState;
  onPan: () => void;
  onPressMap: (pos: LatLng) => void;
  onShadePress: (id: number) => void;
};

export function GameMap({ mapRef, state, onPan, onPressMap, onShadePress }: Props) {
  const { player, radiusM, shades, items, lamps } = state;
  const nowMs = Date.now();

  return (
    <MapView
      ref={mapRef}
      style={StyleSheet.absoluteFill}
      initialRegion={{
        latitude: player.pos.lat,
        longitude: player.pos.lng,
        latitudeDelta: 0.012,
        longitudeDelta: 0.012,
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
      <Circle
        center={{ latitude: player.pos.lat, longitude: player.pos.lng }}
        radius={Math.max(12, radiusM)}
        fillColor="rgba(245, 185, 66, 0.16)"
        strokeColor="rgba(245, 185, 66, 0.85)"
        strokeWidth={2}
      />

      {lamps.map((lamp) =>
        lamp.liveUntilMs > nowMs ? (
          <Circle
            key={`lamp-${lamp.id}`}
            center={{ latitude: lamp.pos.lat, longitude: lamp.pos.lng }}
            radius={LAMP_RANGE_M}
            fillColor="rgba(255, 224, 138, 0.18)"
            strokeColor="rgba(255, 224, 138, 0.7)"
            strokeWidth={1}
          />
        ) : null,
      )}

      {items.map((item) => (
        <Marker
          key={`item-${item.id}`}
          coordinate={{ latitude: item.pos.lat, longitude: item.pos.lng }}
          anchor={{ x: 0.5, y: 0.5 }}
        >
          {item.type === 'wick' ? (
            <View style={styles.wick}>
              <View style={styles.wickTop} />
              <View style={styles.wickBottom} />
            </View>
          ) : (
            <View style={styles.oil} />
          )}
        </Marker>
      ))}

      {shades.map((shade) => (
        <Marker
          key={`shade-${shade.id}`}
          coordinate={{ latitude: shade.pos.lat, longitude: shade.pos.lng }}
          anchor={{ x: 0.5, y: 0.5 }}
          onPress={() => onShadePress(shade.id)}
        >
          <View style={styles.shade}>
            <View style={styles.shadeCore} />
          </View>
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
    transform: [{ translateY: -2 }],
  },
  shade: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(80, 40, 160, 0.55)',
    borderWidth: 2,
    borderColor: '#C9B8FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shadeCore: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#1A0A28',
  },
  oil: {
    width: 18,
    height: 18,
    backgroundColor: colors.oil,
    transform: [{ rotate: '45deg' }],
    borderWidth: 1,
    borderColor: colors.lamp,
  },
  wick: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wickTop: {
    width: 0,
    height: 0,
    borderLeftWidth: 8,
    borderRightWidth: 8,
    borderTopWidth: 9,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: colors.wick,
  },
  wickBottom: {
    width: 0,
    height: 0,
    borderLeftWidth: 8,
    borderRightWidth: 8,
    borderBottomWidth: 9,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderBottomColor: colors.wick,
  },
});