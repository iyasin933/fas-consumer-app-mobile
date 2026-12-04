import { useEffect, useRef, useState } from 'react';
import { Easing, Platform, type Animated } from 'react-native';
import { AnimatedRegion, Marker, MarkerAnimated, type MapMarker } from 'react-native-maps';

import type { IllustrativeVehicle } from '@/features/delivery/utils/illustrativeVehicles';
import { VEHICLE_PIN_IMAGE } from '@/features/map/components/MapMarker';

const ANCHOR = { x: 0.5, y: 0.5 };
const delta = { latitudeDelta: 0, longitudeDelta: 0 };

export function NearbyVehicleMarker({
  vehicle,
  active,
}: {
  vehicle: IllustrativeVehicle;
  active: boolean;
}) {
  const marker = useRef<MapMarker>(null);
  const step = useRef(0);
  const [heading, setHeading] = useState(vehicle.path[0].heading);
  const [position] = useState(() => new AnimatedRegion(vehicle.path[0].coordinate));

  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout>;
    let animation: Animated.CompositeAnimation | undefined;

    const advance = () => {
      const current = vehicle.path[step.current];
      const nextStep = (step.current + 1) % vehicle.path.length;
      const destination = vehicle.path[nextStep].coordinate;
      step.current = nextStep;

      if (Platform.OS === 'android') {
        setHeading(current.heading);
        marker.current?.animateMarkerToCoordinate(destination, vehicle.stepDurationMs);
      } else {
        animation = position.timing({
          ...destination,
          ...delta,
          // AnimatedRegion uses the coordinate fields as its individual target values.
          toValue: 0,
          duration: vehicle.stepDurationMs,
          easing: Easing.linear,
          useNativeDriver: false,
          isInteraction: false,
        });
        animation.start();
      }
      timer = setTimeout(advance, vehicle.stepDurationMs);
    };

    advance();
    return () => {
      clearTimeout(timer);
      animation?.stop();
    };
  }, [active, position, vehicle]);

  if (Platform.OS === 'android') {
    return (
      <Marker
        ref={marker}
        coordinate={vehicle.path[0].coordinate}
        rotation={heading}
        image={VEHICLE_PIN_IMAGE}
        anchor={ANCHOR}
        tracksViewChanges={false}
        zIndex={10}
      />
    );
  }

  return (
    <MarkerAnimated
      coordinate={position}
      image={VEHICLE_PIN_IMAGE}
      anchor={ANCHOR}
      tracksViewChanges={false}
      zIndex={10}
    />
  );
}
