import { useIsFocused, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Platform,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useDeliveryOrderDraftStore } from '@/features/delivery/store/deliveryOrderDraftStore';

import { AddStopButton } from '@/features/map/components/AddStopButton';
import {
  DeliveryBottomSheet,
  type DeliveryBottomSheetHandle,
} from '@/features/map/components/DeliveryBottomSheet';
import { FloatingMapButtons } from '@/features/map/components/FloatingMapButtons';
import { MapDeliverySummary } from '@/features/map/components/MapDeliverySummary';
import { MapLayer, type MapLayerHandle } from '@/features/map/components/MapLayer';
import { MapRecenterButton } from '@/features/map/components/MapRecenterButton';
import { PlacesAutocompleteModal } from '@/features/map/components/PlacesAutocompleteModal';
import { ProceedButton } from '@/features/map/components/ProceedButton';
import { ScheduleDateTimePickerProvider } from '@/features/map/components/ScheduleDateTimePickerProvider';
import { useCurrentLocation } from '@/features/map/hooks/useCurrentLocation';
import { useDirectionsEta } from '@/features/map/hooks/useDirectionsEta';
import {
  fetchPlaceDetails,
  PlacesDetailsError,
  type PlaceSuggestion,
} from '@/features/map/hooks/usePlacesAutocomplete';
import { useReverseGeocode } from '@/features/map/hooks/useReverseGeocode';
import {
  DROPOFF_ID,
  PICKUP_ID,
  canProceed,
  scheduledPickupDropoffComplete,
  useDeliveryFormStore,
} from '@/features/map/store/deliveryFormStore';
import {
  getScheduledPickupDropoffOrderError,
  mergeStopDateTime,
} from '@/features/map/utils/deliverySchedule';
import { useMapColors } from '@/features/map/theme/useMapColors';
import type { LatLng, PlaceValue, PlacesTarget } from '@/features/map/types';
import { MAX_STOPS } from '@/features/map/types';
import { getRoadRouteKey, getRoadRouteWaypoints } from '@/features/map/utils/roadRoute';
import { useAuthStore } from '@/store/authStore';
import type {
  MainTabParamList,
  MapTabScreenNavigationProp,
} from '@/types/navigation.types';

/**
 * Rough haversine-based travel estimate used only as a graceful fallback when
 * the Google Directions API is unavailable (key not provisioned, network
 * error, or quota exhausted). Uses an average urban driving speed so the
 * resulting ETA pill is at least indicative rather than stuck on
 * "Calculating…" forever.
 */
function haversineKm(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const R = 6371;
  const dLat = ((b.latitude - a.latitude) * Math.PI) / 180;
  const dLng = ((b.longitude - a.longitude) * Math.PI) / 180;
  const la1 = (a.latitude * Math.PI) / 180;
  const la2 = (b.latitude * Math.PI) / 180;
  const x =
    Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const AVG_URBAN_SPEED_KMH = 35;
type MapRoute = RouteProp<MainTabParamList, 'Map'>;

function formatRouteDuration(totalSec: number): string {
  const minutes = Math.max(1, Math.round(totalSec / 60));
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours <= 0) return `${mins} min`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

function formatRouteDistance(metres: number): string {
  const miles = metres / 1609.344;
  if (miles < 10) return `${miles.toFixed(1)} mi`;
  return `${Math.round(miles)} mi`;
}

const KNOWN_DIAL_CODES = new Set([
  '+44',
  '+1',
  '+353',
  '+61',
  '+64',
  '+971',
  '+91',
  '+92',
  '+234',
  '+27',
  '+49',
  '+33',
  '+34',
  '+39',
  '+31',
  '+46',
  '+47',
  '+45',
  '+48',
  '+41',
  '+43',
  '+32',
  '+30',
  '+351',
  '+352',
  '+356',
  '+357',
  '+354',
  '+358',
  '+359',
  '+370',
  '+371',
  '+372',
  '+385',
  '+386',
  '+389',
  '+382',
  '+381',
  '+90',
  '+7',
  '+55',
  '+52',
  '+54',
  '+56',
  '+57',
  '+51',
  '+58',
  '+63',
  '+65',
  '+66',
  '+60',
  '+62',
  '+81',
  '+82',
  '+86',
  '+852',
  '+853',
  '+886',
  '+972',
  '+962',
  '+966',
  '+965',
  '+974',
  '+973',
  '+968',
  '+20',
  '+212',
  '+216',
  '+213',
]);

/** Split a full international phone (e.g. +447497227114) into dial code + local. */
function splitRecipientPhone(full: string | undefined): {
  dialCode: string;
  local: string;
} {
  if (!full) return { dialCode: '+44', local: '' };
  const cleaned = full.replace(/[\s\-()]/g, '');
  if (!cleaned.startsWith('+')) return { dialCode: '+44', local: cleaned };
  for (const length of [3, 2]) {
    const code = cleaned.slice(0, length + 1);
    if (KNOWN_DIAL_CODES.has(code)) {
      return { dialCode: code, local: cleaned.slice(length + 1) };
    }
  }
  return { dialCode: '+44', local: cleaned.slice(1) };
}

/**
 * Map Delivery screen — composes:
 *  1. Full-screen Google/Apple map with route pins, a polyline, and the current location.
 *  2. Floating back / kebab buttons.
 *  3. Bottom sheet with tabs + draggable stop list + proceed.
 *  4. A full-screen Places modal (single instance used by every field).
 */
export function MapScreen() {
  const navigation = useNavigation<MapTabScreenNavigationProp>();
  const route = useRoute<MapRoute>();
  const insets = useSafeAreaInsets();
  const c = useMapColors();

  const rows = useDeliveryFormStore((s) => s.rows);
  const tab = useDeliveryFormStore((s) => s.tab);
  const hydrateFromMapRows = useDeliveryOrderDraftStore((s) => s.hydrateFromMapRows);
  const setPlace = useDeliveryFormStore((s) => s.setPlace);
  const setStopExtraDropoff = useDeliveryFormStore((s) => s.setStopExtraDropoff);
  const setWindow = useDeliveryFormStore((s) => s.setWindow);
  const setDateISO = useDeliveryFormStore((s) => s.setDateISO);
  const syncPickupScheduleToNow = useDeliveryFormStore((s) => s.syncPickupScheduleToNow);
  const setRouteMetrics = useDeliveryFormStore((s) => s.setRouteMetrics);
  const routeDurationSec = useDeliveryFormStore((s) => s.routeDurationSec);
  const routeDistanceM = useDeliveryFormStore((s) => s.routeDistanceM);
  const toast = useDeliveryFormStore((s) => s.toast);
  const setToast = useDeliveryFormStore((s) => s.setToast);
  const addStop = useDeliveryFormStore((s) => s.addStop);

  const { width } = useWindowDimensions();
  const narrow = width < 380;

  const actionFooterHorizontalPadding = narrow ? 12 : 16;
  const actionFooterTopPadding = narrow ? 8 : 10;
  const actionFooterMinBottomPadding = narrow ? 10 : 12;
  const actionFooterButtonHeight = narrow ? 44 : 52;
  const actionFooterToastGap = narrow ? 16 : 24;
  const routeFitTopPadding = narrow ? 100 : 118;
  const routeFitSidePadding = narrow ? 40 : 56;
  const routeFitBottomPadding = narrow ? 380 : 420;

  const { coords, refresh } = useCurrentLocation(true);
  const isFocused = useIsFocused();
  const { reverse } = useReverseGeocode();
  const { fetchEta } = useDirectionsEta();

  const mapRef = useRef<MapLayerHandle | null>(null);
  const sheetRef = useRef<DeliveryBottomSheetHandle | null>(null);
  const initialSnapIndex = route.params?.initialSnapIndex ?? 1;

  const [placesTarget, setPlacesTarget] = useState<PlacesTarget | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [routeCoords, setRouteCoords] = useState<LatLng[]>([]);
  const [sheetIndex, setSheetIndex] = useState(initialSnapIndex);
  // Mirror the current `placesTarget` in a ref so the modal's optimistic-close
  // flow (onPickSuggestion → onClose same tick) can still dispatch the result
  // to the correct row after `placesTarget` has been cleared.
  const placesTargetRef = useRef<PlacesTarget | null>(null);
  /** When true, skip overwriting dropoff schedule from fresh Directions ETA. */
  const dropoffScheduleUserEditedRef = useRef(false);

  useEffect(() => {
    syncPickupScheduleToNow();
  }, [syncPickupScheduleToNow]);

  // ── Apply nav params (initialPickup/Dropoff + schedules) ──────────────
  // When transitioning from a repost (repositBookingId present) to a normal
  // flow (no repositBookingId), clear any stale places left over from the
  // repost session so the form starts fresh.
  useEffect(() => {
    const p = route.params;

    if (!p?.repositBookingId) {
      if (!p?.initialPickup) setPlace(PICKUP_ID, null);
      if (!p?.initialDropoff) setPlace(DROPOFF_ID, null);
    }

    if (p?.initialPickup) {
      setPlace(PICKUP_ID, {
        address: p.initialPickup.address,
        lat: p.initialPickup.lat,
        lng: p.initialPickup.lng,
        placeId: p.initialPickup.placeId,
      });
    }

    if (p?.initialDropoff) {
      setPlace(DROPOFF_ID, {
        address: p.initialDropoff.address,
        lat: p.initialDropoff.lat,
        lng: p.initialDropoff.lng,
        placeId: p.initialDropoff.placeId,
      });
      // Re-center the map on the selected dropoff.
      mapRef.current?.animateTo({
        latitude: p.initialDropoff.lat,
        longitude: p.initialDropoff.lng,
      });
    }

    // `route.params` identity already captures this dependency.
  }, [route.params, setPlace]);

  // ── Clear the toast after a short delay ─────────────────────────────────
  useEffect(() => {
    if (!toast) return;
    const h = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(h);
  }, [toast, setToast]);

  // ── Directions ETA: route duration + suggested dropoff window (scheduled) ─
  // `fetchEta` uses Google Directions when configured; otherwise haversine fallback.
  // Dropoff date/time is filled from ETA until the user edits it; pickup time
  // or route changes clear the guard via `etaDepsKey`.
  const pickupRow = rows.find((r) => r.kind === 'pickup');
  const dropoffRow = rows.find((r) => r.kind === 'dropoff');
  const bottomNavInset = 0;
  const actionFooterBottomPadding = Math.max(insets.bottom, actionFooterMinBottomPadding);
  const actionFooterReservedHeight =
    actionFooterTopPadding + actionFooterButtonHeight + actionFooterBottomPadding;
  const proceedEnabled = canProceed(rows, tab);
  const routeSummaryLabel =
    pickupRow?.place &&
    dropoffRow?.place &&
    routeDurationSec != null &&
    routeDistanceM != null
      ? `${formatRouteDistance(routeDistanceM)} • ${formatRouteDuration(routeDurationSec)}`
      : null;
  const stopCount = rows.filter((r) => r.kind === 'stop').length;
  const footerBottom = useSharedValue(bottomNavInset);
  const pickupKey = pickupRow?.place
    ? `${pickupRow.place.lat},${pickupRow.place.lng}`
    : '';
  const dropoffKey = dropoffRow?.place
    ? `${dropoffRow.place.lat},${dropoffRow.place.lng}`
    : '';
  const stopsKey = rows
    .filter((r) => r.kind === 'stop' && r.place)
    .map((r) => `${r.place!.lat},${r.place!.lng}`)
    .join('|');
  const pickupFromISO = pickupRow?.window?.fromISO ?? '';
  const pickupDateISO = pickupRow?.dateISO ?? '';

  const etaDepsKey = `${pickupKey}|${dropoffKey}|${stopsKey}|${pickupFromISO}|${pickupDateISO}`;
  useEffect(() => {
    dropoffScheduleUserEditedRef.current = false;
  }, [etaDepsKey]);

  useEffect(() => {
    footerBottom.value = withTiming(bottomNavInset, {
      duration: 240,
      easing: Easing.out(Easing.cubic),
    });
  }, [bottomNavInset, footerBottom]);

  const actionFooterStyle = useAnimatedStyle(() => ({
    bottom: footerBottom.value,
  }));

  useEffect(() => {
    if (!pickupRow?.place || !dropoffRow?.place) {
      setRouteMetrics(null, null);
      setRouteCoords([]);
      setWindow(DROPOFF_ID, undefined);
      setDateISO(DROPOFF_ID, undefined);
      return;
    }

    let cancelled = false;
    const waypoints = getRoadRouteWaypoints(rows);

    // Same merge as ScheduledPills / validation: pickup calendar + time-of-day.
    // `Date.parse(window.fromISO)` alone ignores a changed date pill until the time is re-saved.
    const departureMs = pickupRow.window?.fromISO
      ? mergeStopDateTime(pickupRow.dateISO, pickupRow.window.fromISO).getTime()
      : Date.now();

    void (async () => {
      const origin = { latitude: pickupRow.place!.lat, longitude: pickupRow.place!.lng };
      const destination = {
        latitude: dropoffRow.place!.lat,
        longitude: dropoffRow.place!.lng,
      };
      setRouteCoords([origin, ...waypoints, destination]);

      const eta = await fetchEta({ origin, destination, waypoints, departureMs });
      if (cancelled) return;

      const roadRoute =
        eta && eta.routeCoords.length >= 2
          ? {
              key: getRoadRouteKey(origin, destination, waypoints),
              coordinates: eta.routeCoords,
            }
          : null;
      let durationSec: number;
      let distanceM: number;
      if (eta) {
        durationSec = eta.durationSec;
        distanceM = eta.distanceM;
        setRouteCoords(
          eta.routeCoords.length >= 2
            ? eta.routeCoords
            : [origin, ...waypoints, destination],
        );
      } else {
        // Graceful fallback — sum haversine distance across the full route and
        // convert to seconds using an average urban speed. This means the pill
        // always shows *something* even if Directions API isn't enabled.
        const points = [origin, ...waypoints, destination];
        let km = 0;
        for (let i = 1; i < points.length; i += 1)
          km += haversineKm(points[i - 1], points[i]);
        durationSec = Math.max(60, Math.round((km / AVG_URBAN_SPEED_KMH) * 3600));
        distanceM = Math.max(1, Math.round(km * 1000));
        setRouteCoords([origin, ...waypoints, destination]);
      }

      setRouteMetrics(durationSec, distanceM, roadRoute);
      const routeFrame =
        eta?.routeCoords && eta.routeCoords.length >= 2
          ? eta.routeCoords
          : [origin, ...waypoints, destination];
      mapRef.current?.fitRoute(routeFrame, {
        top: routeFitTopPadding,
        right: routeFitSidePadding,
        bottom: routeFitBottomPadding + insets.bottom,
        left: routeFitSidePadding,
      });

      if (dropoffScheduleUserEditedRef.current) return;

      // Scheduled: ETA auto-fills the dropoff date/time until the user edits it.
      // Same-day: same auto-fill, but the whole window is clamped inside the
      // selected pickup day so "same day" is always preserved (midnight spill used to make the
      // merged drop-off end land on the morning of the same day, breaking the
      // pickup-before-dropoff validation and leaving Proceed disabled).
      if (tab !== 'scheduled' && tab !== 'sameDay') return;

      const arriveMs = departureMs + durationSec * 1000;
      const arrive = new Date(arriveMs);
      let dropAt = arrive;
      let dropEndMs = arrive.getTime() + 30 * 60 * 1000;
      if (tab === 'sameDay') {
        const pickupDay = new Date(departureMs);
        const eot = new Date(
          pickupDay.getFullYear(),
          pickupDay.getMonth(),
          pickupDay.getDate(),
          23,
          59,
          59,
          999,
        );
        if (arrive.getTime() > eot.getTime()) dropAt = eot;
        dropEndMs = Math.min(dropAt.getTime() + 30 * 60 * 1000, eot.getTime());
      }
      const fromISO = dropAt.toISOString();
      const toISO = new Date(dropEndMs).toISOString();
      setWindow(DROPOFF_ID, { fromISO, toISO });
      // Calendar day for dropoff must follow **arrival**, not pickup's date — otherwise
      // `mergeStopDateTime(dropoff.dateISO, dropoff.window)` overwrites the ETA day and
      // breaks overnight routes + validation (pickup evening / dropoff next morning).
      setDateISO(
        DROPOFF_ID,
        new Date(
          dropAt.getFullYear(),
          dropAt.getMonth(),
          dropAt.getDate(),
          12,
          0,
          0,
          0,
        ).toISOString(),
      );
    })();

    return () => {
      cancelled = true;
    };
    // `pickupKey` / `dropoffKey` / `stopsKey` are intentional stable dep keys.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickupKey, dropoffKey, stopsKey, pickupFromISO, pickupDateISO, tab, insets.bottom]);

  const onDropoffScheduleEdited = useCallback(() => {
    dropoffScheduleUserEditedRef.current = true;
  }, []);

  const recenterMap = useCallback(() => {
    if (routeCoords.length >= 2) {
      mapRef.current?.fitRoute(routeCoords, {
        top: routeFitTopPadding,
        right: routeFitSidePadding,
        bottom: routeFitBottomPadding + insets.bottom,
        left: routeFitSidePadding,
      });
      return;
    }

    const fallbackPlace = pickupRow?.place ?? dropoffRow?.place;
    if (fallbackPlace) {
      mapRef.current?.animateTo({
        latitude: fallbackPlace.lat,
        longitude: fallbackPlace.lng,
      });
      return;
    }

    if (coords) mapRef.current?.animateTo(coords);
  }, [
    coords,
    dropoffRow?.place,
    insets.bottom,
    pickupRow?.place,
    routeCoords,
    routeFitTopPadding,
    routeFitSidePadding,
    routeFitBottomPadding,
  ]);

  // ── Places modal plumbing ───────────────────────────────────────────────
  const openPlaces = useCallback((target: PlacesTarget) => {
    placesTargetRef.current = target;
    setPlacesTarget(target);
  }, []);

  const closeSummary = useCallback(() => setSummaryOpen(false), []);

  const addPickupFromSummary = useCallback(() => {
    closeSummary();
    openPlaces({ kind: 'pickup' });
  }, [closeSummary, openPlaces]);

  const closePlaces = useCallback(() => {
    setPlacesTarget(null);
    // NB: we deliberately do NOT clear `placesTargetRef` here. The modal calls
    // `onClose` on the same tick as `onPickSuggestion`, and the async details
    // resolver still needs the target to write back to the right row.
  }, []);

  const writePlaceToTarget = useCallback(
    (target: PlacesTarget, place: PlaceValue) => {
      if (target.kind === 'pickup') setPlace(PICKUP_ID, place);
      else if (target.kind === 'dropoff') setPlace(DROPOFF_ID, place);
      else if (target.kind === 'stop') setPlace(target.stopId, place);
      else if (target.kind === 'stopExtraDropoff')
        setStopExtraDropoff(target.stopId, place);
      mapRef.current?.animateTo({ latitude: place.lat, longitude: place.lng });
    },
    [setPlace, setStopExtraDropoff],
  );

  // Resolve a tapped suggestion in the BACKGROUND. The modal has already
  // closed by the time this runs, so a slow or failing Google Details request
  // can never freeze the autocomplete UI.
  const handlePickSuggestion = useCallback(
    async (s: PlaceSuggestion) => {
      const target = placesTargetRef.current;
      if (!target) return;
      try {
        const details = await fetchPlaceDetails(s.placeId);
        writePlaceToTarget(target, {
          address: details.address || s.fullText,
          lat: details.lat,
          lng: details.lng,
          placeId: details.placeId,
        });
      } catch (err) {
        const message =
          err instanceof PlacesDetailsError
            ? err.message
            : 'Unknown error resolving place.';
        Alert.alert("Couldn't load that place", message);
      }
    },
    [writePlaceToTarget],
  );

  const handlePickCurrentLocation = useCallback(async () => {
    const target = placesTargetRef.current;
    if (!target) return;
    const pos = coords ?? (await refresh());
    if (!pos) {
      Alert.alert(
        'Location unavailable',
        'Please enable location services and try again.',
      );
      return;
    }
    const rev = await reverse(pos.latitude, pos.longitude);
    writePlaceToTarget(target, {
      address: rev?.address ?? `${pos.latitude.toFixed(5)}, ${pos.longitude.toFixed(5)}`,
      lat: pos.latitude,
      lng: pos.longitude,
      placeId: rev?.placeId,
    });
  }, [coords, refresh, reverse, writePlaceToTarget]);

  const handleClearPlace = useCallback(
    (target: PlacesTarget) => {
      if (target.kind === 'pickup') setPlace(PICKUP_ID, null);
      else if (target.kind === 'dropoff') setPlace(DROPOFF_ID, null);
      else if (target.kind === 'stop') setPlace(target.stopId, null);
      else if (target.kind === 'stopExtraDropoff')
        setStopExtraDropoff(target.stopId, null);
    },
    [setPlace, setStopExtraDropoff],
  );

  // ── GPS button on pickup row ─────────────────────────────────────────────
  const handlePickupGps = useCallback(async () => {
    const pos = coords ?? (await refresh());
    if (!pos) {
      Alert.alert(
        'Location unavailable',
        'Please enable location services and try again.',
      );
      return;
    }
    mapRef.current?.animateTo(pos);
    const rev = await reverse(pos.latitude, pos.longitude);
    setPlace(PICKUP_ID, {
      address: rev?.address ?? `${pos.latitude.toFixed(5)}, ${pos.longitude.toFixed(5)}`,
      lat: pos.latitude,
      lng: pos.longitude,
      placeId: rev?.placeId,
    });
  }, [coords, refresh, reverse, setPlace]);

  const handleProceed = useCallback(() => {
    if (!canProceed(rows, tab)) {
      const pickup = rows.find((r) => r.kind === 'pickup');
      const dropoff = rows.find((r) => r.kind === 'dropoff');
      const addressesOk = Boolean(pickup?.place?.address && dropoff?.place?.address);
      const orderErr =
        addressesOk && scheduledPickupDropoffComplete(rows)
          ? getScheduledPickupDropoffOrderError(tab, rows)
          : null;
      const scheduleMissing =
        addressesOk && tab === 'scheduled' && !scheduledPickupDropoffComplete(rows);
      setToast(
        orderErr ??
          (scheduleMissing
            ? 'Set pickup date & time and dropoff date & time to continue.'
            : 'Please fill in both pickup and dropoff.'),
      );
      return;
    }

    // Validate pickup time is not in the past
    const pickup = rows.find((r) => r.kind === 'pickup');
    if (tab === 'scheduled' && pickup?.window?.fromISO && pickup?.dateISO) {
      const pickupDateTime = mergeStopDateTime(pickup.dateISO, pickup.window.fromISO);
      if (pickupDateTime.getTime() < Date.now() - 5 * 60 * 1000) {
        Alert.alert(
          'Pickup time is in the past',
          'Please select a future pickup date and time before proceeding.',
          [{ text: 'OK' }],
        );
        return;
      }
    }

    hydrateFromMapRows(rows, tab);

    // Prefill recipient from the original booking when reposting so the
    // recipient step isn't empty.
    const repostName = route.params?.repostRecipientName;
    const repostPhone = route.params?.repostRecipientPhone;
    if (repostName || repostPhone) {
      const { dialCode, local } = splitRecipientPhone(repostPhone);
      const fallbackName = (() => {
        if (repostName?.trim()) return repostName.trim();
        const user = useAuthStore.getState().user;
        const fullName = [user?.firstName, user?.lastName]
          .filter(Boolean)
          .join(' ')
          .trim();
        return fullName || '';
      })();
      useDeliveryOrderDraftStore.getState().setRecipient({
        recipientName: fallbackName,
        recipientDialCode: dialCode,
        recipientPhoneLocal: local,
      });
    }

    const repostId = route.params?.repositBookingId;
    if (repostId) {
      // Repost flow: keep the booking id so the final step reposts instead of
      // creating. Users can still edit contents, recipient, and vehicle.
      navigation.navigate('AddDeliveryContents', {
        repositBookingId: repostId,
      });
      return;
    }

    navigation.navigate('AddDeliveryContents');
  }, [
    hydrateFromMapRows,
    navigation,
    rows,
    route.params?.repositBookingId,
    route.params?.repostRecipientName,
    route.params?.repostRecipientPhone,
    setToast,
    tab,
  ]);

  const handleSheetChange = useCallback((index: number) => {
    if (index === 0 || index === 1 || index === 2) setSheetIndex(index);
  }, []);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        root: { flex: 1 },
        recenterButton: { zIndex: 22, elevation: 22 },
        recenterDefault: { bottom: narrow ? '65%' : '67%' },
        recenterCollapsed: { bottom: narrow ? '35%' : '37%' },
        actionFooter: {
          position: 'absolute',
          left: 0,
          right: 0,
          zIndex: 30,
          elevation: 30,
          paddingHorizontal: actionFooterHorizontalPadding,
          paddingTop: actionFooterTopPadding,
          paddingBottom: actionFooterMinBottomPadding,
          borderTopWidth: StyleSheet.hairlineWidth,
          ...Platform.select({
            ios: {
              shadowColor: '#000000',
              shadowOffset: { width: 0, height: -2 },
              shadowOpacity: 0.06,
              shadowRadius: 8,
            },
            default: {},
          }),
        },
        footerActionsRow: {
          flexDirection: 'row',
          alignItems: 'stretch',
          gap: narrow ? 8 : 10,
        },
        footerActionCellAdd: { flex: 4, minWidth: 0 },
        footerActionCellProceed: { flex: 7, minWidth: 0 },
        footerActionFill: { alignSelf: 'stretch', width: '100%' },
        toast: {
          position: 'absolute',
          left: 20,
          right: 20,
          paddingVertical: 12,
          paddingHorizontal: 16,
          borderRadius: 10,
        },
        toastTxt: {
          fontSize: narrow ? 12 : 13,
          fontWeight: '600',
          textAlign: 'center',
        },
      }),
    [
      narrow,
      actionFooterHorizontalPadding,
      actionFooterTopPadding,
      actionFooterMinBottomPadding,
    ],
  );

  return (
    <View style={[styles.root, { backgroundColor: c.background }]}>
      <ScheduleDateTimePickerProvider>
        {/*
          Intentionally not forwarding `initialRegion` — MapLayer falls back to
          its UK-wide default. Users set pickup from search or the GPS control.
        */}
        <MapLayer
          ref={mapRef}
          showUserLocation={isFocused && coords !== null}
          rows={rows}
          routeCoords={routeCoords}
          routeSummaryLabel={routeSummaryLabel}
        />

        <FloatingMapButtons
          onBack={() => {
            if (navigation.canGoBack()) navigation.goBack();
          }}
          onMenu={() => setSummaryOpen(true)}
        />

        {sheetIndex < 2 ? (
          <MapRecenterButton
            accessibilityLabel="Recenter route map"
            onPress={recenterMap}
            style={[
              styles.recenterButton,
              sheetIndex === 0 ? styles.recenterCollapsed : styles.recenterDefault,
            ]}
          />
        ) : null}

        <DeliveryBottomSheet
          ref={sheetRef}
          initialSnapIndex={initialSnapIndex}
          bottomContentInset={actionFooterReservedHeight + actionFooterToastGap}
          onChange={handleSheetChange}
          onOpenPlaces={openPlaces}
          onClearPlace={handleClearPlace}
          onPickupGps={handlePickupGps}
          onDropoffScheduleEdited={onDropoffScheduleEdited}
        />

        <Animated.View
          style={[
            styles.actionFooter,
            {
              backgroundColor: c.surface,
              borderTopColor: c.hairline,
              paddingBottom: actionFooterBottomPadding,
            },
            actionFooterStyle,
          ]}
        >
          <View style={styles.footerActionsRow}>
            <View style={styles.footerActionCellAdd}>
              <AddStopButton
                onPress={() => addStop()}
                disabled={stopCount >= MAX_STOPS}
                style={styles.footerActionFill}
              />
            </View>
            <View style={styles.footerActionCellProceed}>
              <ProceedButton
                enabled={proceedEnabled}
                onPress={handleProceed}
                style={styles.footerActionFill}
              />
            </View>
          </View>
        </Animated.View>

        {toast && (
          <Animated.View
            entering={FadeIn.duration(150)}
            exiting={FadeOut.duration(150)}
            style={[
              styles.toast,
              {
                backgroundColor: c.toastBg,
                bottom:
                  bottomNavInset + actionFooterReservedHeight + actionFooterToastGap,
              },
            ]}
            pointerEvents="none"
          >
            <Text style={[styles.toastTxt, { color: c.toastText }]}>{toast}</Text>
          </Animated.View>
        )}

        <MapDeliverySummary
          visible={isFocused && summaryOpen}
          rows={rows}
          tab={tab}
          routeEstimate={routeSummaryLabel}
          onClose={closeSummary}
          onAddPickup={addPickupFromSummary}
        />

        {/* Last so z-index wins over map, sheet, and floating controls (not RN Modal). */}
        <PlacesAutocompleteModal
          visible={!!placesTarget}
          onClose={closePlaces}
          onPickSuggestion={handlePickSuggestion}
          onPickCurrentLocation={handlePickCurrentLocation}
          bias={coords ? { lat: coords.latitude, lng: coords.longitude } : undefined}
          title={placesTargetTitle(placesTarget)}
        />
      </ScheduleDateTimePickerProvider>
    </View>
  );
}

function placesTargetTitle(t: PlacesTarget | null): string {
  if (!t) return 'Search location';
  if (t.kind === 'pickup') return 'Search pickup location';
  if (t.kind === 'dropoff') return 'Search dropoff location';
  if (t.kind === 'stop') return 'Search stop location';
  return 'Search dropoff location';
}
