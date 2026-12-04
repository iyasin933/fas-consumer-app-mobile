import { useMemo } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { ROUTE_MARKER_COLORS } from '@/shared/theme/routeMarkers';

export const ENDPOINT_PIN_IMAGES = {
  pickup: {
    light: require('../../../../assets/images/map-pickup-pin.png'),
    dark: require('../../../../assets/images/map-pickup-pin-dark.png'),
  },
  dropoff: require('../../../../assets/images/map-dropoff-pin.png'),
} as const;
export const ENDPOINT_PIN_ANCHOR = { x: 0.5, y: 1 };
export const ENDPOINT_PIN_CENTER_OFFSET = { x: 0, y: -20 };
export const VEHICLE_PIN_IMAGE = require('../../../../assets/images/map-nearby-vehicle.png');

/**
 * The numbered marker for an intermediate stop.
 */
export function MapStopBadge({ number }: { number: number | undefined }) {
  const { width } = useWindowDimensions();
  const narrow = width < 380;
  const styles = useMemo(() => createStopStyles(narrow), [narrow]);

  return (
    <View style={styles.wrap}>
      <View style={styles.pin}>
        <Text style={styles.txt}>{number}</Text>
      </View>
      <View style={styles.stem} />
    </View>
  );
}

function createStopStyles(narrow: boolean) {
  const diameter = narrow ? 28 : 30;
  return StyleSheet.create({
    wrap: { alignItems: 'center' },
    pin: {
      width: diameter,
      height: diameter,
      borderRadius: diameter / 2,
      backgroundColor: ROUTE_MARKER_COLORS.stop,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
      borderColor: '#ffffff',
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.25,
      shadowRadius: 3,
      elevation: 4,
    },
    stem: {
      width: 0,
      height: 0,
      borderLeftWidth: 6,
      borderRightWidth: 6,
      borderTopWidth: 8,
      borderTopColor: ROUTE_MARKER_COLORS.stop,
      borderLeftColor: 'transparent',
      borderRightColor: 'transparent',
      marginTop: -2,
    },
    txt: {
      color: '#ffffff',
      fontWeight: '800',
      fontSize: narrow ? 11 : 12,
    },
  });
}
