import type { DeliveryStop, LatLng } from '@/features/map/types';

export type RoadRoute = {
  key: string;
  coordinates: LatLng[];
};

export function getRoadRouteKey(
  pickup: LatLng,
  dropoff: LatLng,
  waypoints: LatLng[],
): string {
  return [pickup, ...waypoints, dropoff]
    .map(({ latitude, longitude }) => `${latitude},${longitude}`)
    .join('|');
}

export function getRoadRouteWaypoints(rows: DeliveryStop[]): LatLng[] {
  return rows.flatMap(({ kind, place }) =>
    kind === 'stop' && place ? [{ latitude: place.lat, longitude: place.lng }] : [],
  );
}
