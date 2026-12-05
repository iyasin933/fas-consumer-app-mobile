import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform } from 'react-native';
import { Marker, type MapMarker } from 'react-native-maps';

import type { IllustrativeVehicle } from '@/features/delivery/utils/illustrativeVehicles';
import { VEHICLE_PIN_IMAGE } from '@/features/map/components/MapMarker';

const ANCHOR = { x: 0.5, y: 0.5 };
const AnimatedMarker = Animated.createAnimatedComponent(Marker);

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
  const [position] = useState(() => {
    const { latitude, longitude } = vehicle.path[0].coordinate;
    return {
      latitude: new Animated.Value(latitude),
      longitude: new Animated.Value(longitude),
    };
  });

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
        const animationConfig = {
          duration: vehicle.stepDurationMs,
          easing: Easing.linear,
          useNativeDriver: false,
          isInteraction: false,
        };
        animation = Animated.parallel([
          Animated.timing(position.latitude, {
            ...animationConfig,
            toValue: destination.latitude,
          }),
          Animated.timing(position.longitude, {
            ...animationConfig,
            toValue: destination.longitude,
          }),
        ]);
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
    <AnimatedMarker
      coordinate={position}
      image={VEHICLE_PIN_IMAGE}
      anchor={ANCHOR}
      tracksViewChanges={false}
      zIndex={10}
    />
  );
}
