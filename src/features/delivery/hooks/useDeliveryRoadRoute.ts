import { useEffect, useMemo, useState } from 'react';

import { useDirectionsEta } from '@/features/map/hooks/useDirectionsEta';
import { useDeliveryFormStore } from '@/features/map/store/deliveryFormStore';
import type { LatLng } from '@/features/map/types';
import { mergeStopDateTime } from '@/features/map/utils/deliverySchedule';
import {
  getRoadRouteKey,
  getRoadRouteWaypoints,
  type RoadRoute,
} from '@/features/map/utils/roadRoute';

const EMPTY_ROUTE: LatLng[] = [];

type RouteOptions = {
  active: boolean;
  waypoints?: LatLng[];
  useCurrentDraft?: boolean;
};

export function useDeliveryRoadRoute(
  pickup: LatLng | null,
  dropoff: LatLng | null,
  { active, waypoints: bookedWaypoints, useCurrentDraft = true }: RouteOptions,
): LatLng[] {
  const rows = useDeliveryFormStore((state) => state.rows);
  const plannedRoute = useDeliveryFormStore((state) => state.roadRoute);
  const { fetchEta } = useDirectionsEta();
  const [fetchedRoute, setFetchedRoute] = useState<RoadRoute | null>(null);

  const request = useMemo(() => {
    if (!pickup || !dropoff) return null;
    const pickupRow = rows.find((row) => row.kind === 'pickup');
    const dropoffPlace = rows.find((row) => row.kind === 'dropoff')?.place;
    const matchesDraft =
      useCurrentDraft &&
      pickupRow?.place?.lat === pickup.latitude &&
      pickupRow.place.lng === pickup.longitude &&
      dropoffPlace?.lat === dropoff.latitude &&
      dropoffPlace.lng === dropoff.longitude;
    const waypoints =
      bookedWaypoints ?? (matchesDraft ? getRoadRouteWaypoints(rows) : []);
    const departureMs =
      matchesDraft && pickupRow.window?.fromISO
        ? mergeStopDateTime(pickupRow.dateISO, pickupRow.window.fromISO).getTime()
        : undefined;
    return {
      key: getRoadRouteKey(pickup, dropoff, waypoints),
      origin: pickup,
      destination: dropoff,
      waypoints,
      departureMs,
    };
  }, [bookedWaypoints, dropoff, pickup, rows, useCurrentDraft]);

  const roadRoute =
    plannedRoute && plannedRoute.key === request?.key
      ? plannedRoute
      : fetchedRoute && fetchedRoute.key === request?.key
        ? fetchedRoute
        : null;

  useEffect(() => {
    if (!active || !request || roadRoute) return;
    let cancelled = false;

    void fetchEta(request).then((eta) => {
      if (!cancelled && eta && eta.routeCoords.length >= 2) {
        setFetchedRoute({ key: request.key, coordinates: eta.routeCoords });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [active, fetchEta, request, roadRoute]);

  return roadRoute?.coordinates ?? EMPTY_ROUTE;
}
