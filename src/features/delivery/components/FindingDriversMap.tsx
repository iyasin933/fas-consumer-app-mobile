import { useIsFocused } from '@react-navigation/native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import MapView, {
  Marker,
  Polyline,
  PROVIDER_DEFAULT,
  PROVIDER_GOOGLE,
  type LatLng,
  type Region,
} from 'react-native-maps';

import { NearbyVehicleMarker } from '@/features/delivery/components/NearbyVehicleMarker';
import { useDeliveryRoadRoute } from '@/features/delivery/hooks/useDeliveryRoadRoute';
import { getIllustrativeVehicles } from '@/features/delivery/utils/illustrativeVehicles';
import {
  ENDPOINT_PIN_ANCHOR,
  ENDPOINT_PIN_CENTER_OFFSET,
  ENDPOINT_PIN_IMAGES,
} from '@/features/map/components/MapMarker';
import { MapRecenterButton } from '@/features/map/components/MapRecenterButton';
import { useTheme } from '@/hooks/useTheme';
import { DARK_MAP_STYLE } from '@/shared/theme/mapStyle';
import { ROUTE_MARKER_COLORS } from '@/shared/theme/routeMarkers';

const DEFAULT_CENTER = { latitude: 51.5074, longitude: -0.1278 };
const EMPTY_FRAME: LatLng[] = [];
const SEARCH_DELTA = 0.012;

type Props = {
  loadId: string;
  pickup: LatLng | null;
  dropoff: LatLng | null;
  findingDrivers: boolean;
};

export function FindingDriversMap({ loadId, pickup, dropoff, findingDrivers }: Props) {
  const { colors, isDark } = useTheme();
  const isFocused = useIsFocused();
  const { width } = useWindowDimensions();
  const narrow = width < 380;
  const mapRef = useRef<MapView>(null);
  const mapHeightRef = useRef(0);
  const [laidOut, setLaidOut] = useState(false);
  const [readyTheme, setReadyTheme] = useState<boolean | null>(null);
  const theme = isDark ? 'dark' : 'light';

  const focusRegion = useMemo<Region>(() => {
    const center = pickup ?? dropoff ?? DEFAULT_CENTER;
    const latitudeDelta = pickup ? SEARCH_DELTA : 0.035;
    return {
      ...center,
      latitudeDelta,
      longitudeDelta:
        latitudeDelta / Math.max(0.45, Math.cos((center.latitude * Math.PI) / 180)),
    };
  }, [dropoff, pickup]);

  const roadRoute = useDeliveryRoadRoute(pickup, dropoff, { active: isFocused });
  const framePoints = useMemo(() => {
    if (findingDrivers || !pickup || !dropoff) return EMPTY_FRAME;
    if (pickup.latitude === dropoff.latitude && pickup.longitude === dropoff.longitude) {
      return EMPTY_FRAME;
    }
    return roadRoute.length >= 2 ? roadRoute : [pickup, dropoff];
  }, [dropoff, findingDrivers, pickup, roadRoute]);
  const vehicles = useMemo(
    () => (findingDrivers && pickup ? getIllustrativeVehicles(pickup, loadId) : []),
    [findingDrivers, loadId, pickup],
  );
  const recenter = useCallback(
    (animated: boolean) => {
      if (framePoints.length >= 2) {
        const side = narrow ? 30 : 44;
        const vertical = Math.min(48, Math.floor(mapHeightRef.current / 4));
        mapRef.current?.fitToCoordinates(framePoints, {
          animated,
          edgePadding: { top: vertical, right: side, bottom: vertical, left: side },
        });
        return;
      }
      mapRef.current?.animateToRegion(focusRegion, animated ? 350 : 0);
    },
    [focusRegion, framePoints, narrow],
  );

  useEffect(() => {
    if (!isFocused || !laidOut || readyTheme !== isDark) return;
    // The route needs the final map height after the quote drawer expands.
    const frame = setTimeout(() => recenter(!findingDrivers), findingDrivers ? 0 : 300);
    return () => clearTimeout(frame);
  }, [findingDrivers, isDark, isFocused, laidOut, readyTheme, recenter]);

  return (
    <View
      style={[styles.stage, { backgroundColor: colors.background }]}
      onLayout={({ nativeEvent: { layout } }) => {
        mapHeightRef.current = layout.height;
        setLaidOut(layout.height > 0 && layout.width > 0);
      }}
    >
      <MapView
        key={theme}
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : PROVIDER_DEFAULT}
        initialRegion={focusRegion}
        onMapReady={() => setReadyTheme(isDark)}
        rotateEnabled={false}
        pitchEnabled={false}
        showsCompass={false}
        showsMyLocationButton={false}
        toolbarEnabled={false}
        loadingEnabled
        loadingBackgroundColor={colors.background}
        userInterfaceStyle={theme}
        customMapStyle={isDark && Platform.OS === 'android' ? DARK_MAP_STYLE : undefined}
      >
        {roadRoute.length >= 2 ? (
          <Polyline
            coordinates={roadRoute}
            strokeColor={ROUTE_MARKER_COLORS.pickup}
            strokeWidth={4}
            lineCap="round"
            lineJoin="round"
          />
        ) : null}
        {vehicles.map((vehicle) => (
          <NearbyVehicleMarker
            key={`${loadId}:${pickup?.latitude}:${pickup?.longitude}:${vehicle.id}`}
            vehicle={vehicle}
            active={isFocused && laidOut && readyTheme === isDark}
          />
        ))}
        {pickup ? (
          <Marker
            coordinate={pickup}
            image={ENDPOINT_PIN_IMAGES.pickup[theme]}
            anchor={ENDPOINT_PIN_ANCHOR}
            centerOffset={ENDPOINT_PIN_CENTER_OFFSET}
            tracksViewChanges={false}
            zIndex={30}
          />
        ) : null}
        {dropoff ? (
          <Marker
            coordinate={dropoff}
            image={ENDPOINT_PIN_IMAGES.dropoff}
            anchor={ENDPOINT_PIN_ANCHOR}
            centerOffset={ENDPOINT_PIN_CENTER_OFFSET}
            tracksViewChanges={false}
            zIndex={28}
          />
        ) : null}
      </MapView>
      <MapRecenterButton
        accessibilityLabel={
          findingDrivers && pickup ? 'Recenter on pickup' : 'Recenter quotes map'
        }
        onPress={() => recenter(true)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1, overflow: 'hidden', zIndex: 0 },
});
