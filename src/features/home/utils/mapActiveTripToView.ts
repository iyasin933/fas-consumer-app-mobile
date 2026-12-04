import type { ActiveTripCardVm, ActiveTripRaw } from '@/types/activeTrip.types';

function pickStr(o: unknown, keys: string[]): string {
  if (!o || typeof o !== 'object') return '';
  const r = o as Record<string, unknown>;
  for (const k of keys) {
    const v = r[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

function pickScalarStr(v: unknown): string {
  if (typeof v === 'string' && v.trim()) return v.trim();
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return '';
}

function sortTsOf(o: ActiveTripRaw): number {
  const roots = tripRoots(o);
  const candidates = [
    firstPickStr(roots, ['pickUpDate', 'pickupDate', 'pickup_date', 'pickUp_date']),
    firstPickStr(roots, [
      'createdAt',
      'created_at',
      'recordCreatedAt',
      'record_created_at',
    ]),
    firstPickStr(roots, [
      'updatedAt',
      'updated_at',
      'recordUpdatedAt',
      'record_updated_at',
    ]),
    firstPickStr(roots, [
      'pickupAt',
      'pickupTime',
      'scheduledPickup',
      'startTime',
      'departureTime',
      'readyAt',
      'eventTime',
      'createdOn',
    ]),
    pickScalarStr(pickNested(o, ['load', 'pickUpDate'])) ||
      pickScalarStr(pickNested(o, ['load', 'createdAt'])) ||
      pickScalarStr(pickNested(o, ['load', 'updatedAt'])),
  ].filter(Boolean);

  for (const candidate of candidates) {
    const direct = Number(candidate);
    if (Number.isFinite(direct) && direct > 0) {
      return direct < 1e12 ? direct * 1000 : direct;
    }
    const parsed = Date.parse(candidate);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function pickNested(o: unknown, path: string[]): unknown {
  let cur: unknown = o;
  for (const p of path) {
    if (!cur || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return cur;
}

/** Merge root + common nested trip containers so we read fields wherever the API puts them. */
function tripRoots(o: ActiveTripRaw): ActiveTripRaw[] {
  const roots: ActiveTripRaw[] = [o];
  for (const path of [
    ['load'],
    ['trip'],
    ['ride'],
    ['booking'],
    ['order'],
    ['data'],
    ['activeTrip'],
  ]) {
    const n = pickNested(o, path);
    if (n && typeof n === 'object') roots.push(n as ActiveTripRaw);
  }
  return roots;
}

function firstPickStr(roots: ActiveTripRaw[], keys: string[]): string {
  for (const root of roots) {
    const s = pickStr(root, keys);
    if (s) return s;
  }
  return '';
}

function idOf(o: ActiveTripRaw, index: number): string {
  const roots = tripRoots(o);
  const id =
    firstPickStr(roots, ['id', 'uuid', 'loadId', 'bookingId', 'tripId', 'rideId']) ||
    String(pickNested(o, ['load', 'id']) ?? '') ||
    String(pickNested(o, ['trip', 'id']) ?? '') ||
    String(pickNested(o, ['booking', 'id']) ?? '');
  return id || `trip-${index}`;
}

function loadIdOf(o: ActiveTripRaw): string {
  const roots = tripRoots(o);
  return (
    firstPickStr(roots, ['tegLoadId', 'teg_load_id', 'loadId', 'load_id']) ||
    pickScalarStr(pickNested(o, ['load', 'loadId'])) ||
    pickScalarStr(pickNested(o, ['load', 'id'])) ||
    pickScalarStr(pickNested(o, ['selectedQuote', 'loadId'])) ||
    pickScalarStr(pickNested(o, ['selectedQuote', 'load_id'])) ||
    ''
  );
}

function bookingIdOf(o: ActiveTripRaw): string {
  const roots = tripRoots(o);
  return (
    firstPickStr(roots, ['bookingId', 'booking_id', 'uuid']) ||
    pickScalarStr(pickNested(o, ['booking', 'id'])) ||
    ''
  );
}

function publicLoadIdOf(o: ActiveTripRaw): string {
  const roots = tripRoots(o);
  return (
    firstPickStr(roots, ['publicLoadId', 'public_load_id', 'dropyouLoadId']) ||
    pickScalarStr(pickNested(o, ['load', 'publicLoadId'])) ||
    pickScalarStr(pickNested(o, ['load', 'public_load_id'])) ||
    ''
  );
}

/** Maps API trip/load objects into home card fields (best-effort across shapes). */
export function mapActiveTripToView(o: ActiveTripRaw, index: number): ActiveTripCardVm {
  const roots = tripRoots(o);
  const load = pickNested(o, ['load']);

  const user =
    pickNested(o, ['user']) ??
    pickNested(o, ['passenger']) ??
    pickNested(o, ['customer']) ??
    pickNested(o, ['rider']) ??
    pickNested(o, ['load', 'user']);

  const selectedQuote = pickNested(o, ['selectedQuote']);
  const quoteOwnerLabel =
    selectedQuote && typeof selectedQuote === 'object'
      ? pickStr(selectedQuote as ActiveTripRaw, [
          'quote_owner_company_name',
          'quoteOwnerCompanyName',
        ])
      : '';

  const first = pickStr(user, ['firstName']);
  const last = pickStr(user, ['lastName']);
  const passenger =
    [first, last].filter(Boolean).join(' ') ||
    firstPickStr(roots, ['passengerName', 'customerName', 'riderName', 'driverName']) ||
    pickStr(user as ActiveTripRaw, ['name', 'email', 'phone', 'fullName']) ||
    quoteOwnerLabel ||
    'Passenger';

  const pickup =
    firstPickStr(roots, [
      'pickUpAddress',
      'pickupAddress',
      'originAddress',
      'fromAddress',
      'pickup_location',
      'pickupLocation',
      'origin',
      'from',
      'startAddress',
    ]) ||
    pickStr(load as ActiveTripRaw, [
      'pickupAddress',
      'pickup',
      'origin',
      'fromAddress',
    ]) ||
    pickStr(pickNested(load, ['pickup']), ['address', 'formatted', 'street']) ||
    pickStr(pickNested(o, ['pickUpAddress']), ['address']) ||
    '—';

  const drop =
    firstPickStr(roots, [
      'dropOffAddress',
      'dropoffAddress',
      'destinationAddress',
      'toAddress',
      'deliveryAddress',
      'dropoff_location',
      'dropoffLocation',
      'destination',
      'to',
      'endAddress',
    ]) ||
    pickStr(load as ActiveTripRaw, [
      'dropoffAddress',
      'dropoff',
      'destination',
      'toAddress',
    ]) ||
    pickStr(pickNested(load, ['dropoff']), ['address', 'formatted', 'street']) ||
    pickStr(pickNested(o, ['dropOffAddress']), ['address']) ||
    '—';

  const status =
    firstPickStr(roots, [
      'status',
      'tripStatus',
      'bookingStatus',
      'rideStatus',
      'loadStatus',
    ]) ||
    pickStr(load as ActiveTripRaw, ['status']) ||
    'Arriving Soon';

  const originTime =
    firstPickStr(roots, [
      'pickupTime',
      'pick_up_time',
      'scheduledPickup',
      'pickupAt',
      'startTime',
      'departureTime',
    ]) ||
    pickStr(load as ActiveTripRaw, ['pickupTime']) ||
    '—';
  const destTime =
    firstPickStr(roots, [
      'dropoffTime',
      'drop_off_time',
      'deliveryTime',
      'scheduledDropoff',
      'dropoffAt',
      'endTime',
      'arrivalTime',
    ]) ||
    pickStr(load as ActiveTripRaw, ['dropoffTime']) ||
    'ASAP';

  const vehicleNested =
    pickNested(o, ['vehicle']) ??
    pickNested(load, ['vehicle']) ??
    pickNested(o, ['selectedVehicle']);
  const vehicleFromNested =
    vehicleNested && typeof vehicleNested === 'object'
      ? pickStr(vehicleNested as ActiveTripRaw, [
          'name',
          'type',
          'label',
          'title',
          'vehicleName',
        ])
      : '';

  const vehicle =
    vehicleFromNested ||
    firstPickStr(roots, [
      'vehicleName',
      'vehicle_name',
      'vehicleType',
      'vehicle_type',
      'transportType',
      'transport_name',
      'transport_type',
      'vanType',
      'van_type',
      'carType',
      'car_type',
      'equipmentType',
      'equipment_type',
      'riderVehicle',
      'rideVehicle',
    ]) ||
    pickStr(load as ActiveTripRaw, [
      'vehicleName',
      'vehicleType',
      'vanType',
      'vehicle',
    ]) ||
    (selectedQuote && typeof selectedQuote === 'object'
      ? pickStr(selectedQuote as ActiveTripRaw, [
          'vehicleName',
          'vehicle',
          'vehicleType',
          'vehicle_label',
        ])
      : '');

  return {
    id: idOf(o, index),
    loadId: loadIdOf(o),
    publicLoadId: publicLoadIdOf(o),
    bookingId: bookingIdOf(o),
    podSubmitted: typeof o.podSubmitted === 'boolean' ? o.podSubmitted : undefined,
    passengerLabel: passenger,
    statusLabel: status,
    vehicleName: vehicle,
    originAddress: pickup,
    destAddress: drop,
    originTimeLabel: originTime,
    destTimeLabel: destTime,
    sortTs: sortTsOf(o),
  };
}
