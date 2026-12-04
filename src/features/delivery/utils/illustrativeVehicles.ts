import type { LatLng } from '@/features/map/types';

const VEHICLE_COUNT = 5;
const METRES_PER_DEGREE = 111_320;
const PATH_STEPS = 8;

export type IllustrativeVehicle = {
  id: number;
  path: { coordinate: LatLng; heading: number }[];
  stepDurationMs: number;
};

/** Give each search vehicle a stable, small loop near pickup. */
export function getIllustrativeVehicles(pickup: LatLng, loadId: string) {
  let seed = 0;
  for (const char of loadId) {
    seed = (Math.imul(seed, 31) + char.charCodeAt(0)) >>> 0;
  }
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x1_0000_0000;
  };
  const startAngle = random() * Math.PI * 2;
  const sector = (Math.PI * 2) / VEHICLE_COUNT;
  const metresPerLongitude =
    METRES_PER_DEGREE * Math.max(0.1, Math.cos((pickup.latitude * Math.PI) / 180));

  return Array.from({ length: VEHICLE_COUNT }, (_, id): IllustrativeVehicle => {
    const angle = startAngle + (id + random() * 0.45) * sector;
    const metres = 150 + random() * 175;
    const phase = random() * Math.PI * 2;
    const radius = 42 + random() * 20;
    const north = Math.cos(angle) * metres;
    const east = Math.sin(angle) * metres;
    const path = Array.from({ length: PATH_STEPS }, (_, step) => {
      const position = phase + (step / PATH_STEPS) * Math.PI * 2;
      const latitude =
        pickup.latitude + (north + Math.cos(position) * radius) / METRES_PER_DEGREE;
      const longitude =
        pickup.longitude + (east + Math.sin(position) * radius) / metresPerLongitude;

      return {
        coordinate: {
          latitude: Math.max(-90, Math.min(90, latitude)),
          longitude: ((longitude + 540) % 360) - 180,
        },
        heading: ((position * 180) / Math.PI + 90 + 180 / PATH_STEPS) % 360,
      };
    });

    return { id, path, stepDurationMs: 2_800 + Math.round(random() * 1_400) };
  });
}
