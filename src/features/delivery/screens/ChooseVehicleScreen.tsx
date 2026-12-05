import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { isAxiosError } from 'axios';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  buildConsumerBookingPriceParams,
  consumerBookingPriceQueryRecord,
  summarizeConsumerBookingPriceError,
  type DeliveryVehicleDto,
} from '@/features/delivery/api/consumerBookingPriceApi';
import { buildDropyouLoadPayload } from '@/features/delivery/api/buildDropyouLoadPayload';
import {
  createDropyouLoad,
  summarizeDropyouLoadError,
} from '@/features/delivery/api/dropyouLoadApi';
import {
  extractLoadIdFromRepostResponse,
  repostBooking,
  type RepostBookingBody,
} from '@/api/modules/dropyou.api';
import { notifyLoadCreatedForQuotes } from '@/features/delivery/socket/loadQuotesSubscriptionBridge';
import { VehicleOptionCard } from '@/features/delivery/components/VehicleOptionCard';
import { useConsumerBookingPriceVehicles } from '@/features/delivery/hooks/useConsumerBookingPriceVehicles';
import { useDeliveryOrderDraftStore } from '@/features/delivery/store/deliveryOrderDraftStore';
import { isValidRecipientPhone } from '@/features/delivery/utils/recipientPhone';
import { useDeliveryFormStore } from '@/features/map/store/deliveryFormStore';
import { getScheduledPickupDropoffOrderError } from '@/features/map/utils/deliverySchedule';
import { useTheme } from '@/hooks/useTheme';
import { useAuthStore } from '@/store/authStore';
import { captureSafe } from '@/services/posthog';
import { InteractiveEmptyState } from '@/shared/components/InteractiveEmptyState';
import { Skeleton } from '@/shared/components/Skeleton';
import { env } from '@/shared/config/env';
import { spacing } from '@/shared/theme/spacing';
import { typography } from '@/shared/theme/typography';
import type { RootStackParamList } from '@/types/navigation.types';

const BOOKING_PRICE_URL = `${env.apiUrl.replace(/\/$/, '')}/consumer/booking/price`;

const GUEST_VEHICLE_PREVIEW: DeliveryVehicleDto[] = [
  {
    id: 'guest-small-van',
    name: 'Small Van',
    minPrice: 45,
    maxPrice: 75,
    loadCapacity: 400,
    surfaceAreaCapacity: 2.4,
  },
  {
    id: 'guest-transit-van',
    name: 'Transit Van',
    minPrice: 75,
    maxPrice: 120,
    loadCapacity: 900,
    surfaceAreaCapacity: 4.8,
  },
  {
    id: 'guest-luton-van',
    name: 'Luton Van',
    minPrice: 120,
    maxPrice: 190,
    loadCapacity: 1100,
    surfaceAreaCapacity: 8.2,
  },
];

/** GBP vehicle quote from API → pence for Stripe (`amount` smallest unit). */
function vehicleQuoteToAmountPence(v: DeliveryVehicleDto): number {
  const pounds = v.priceWithVat ?? v.maxPrice ?? v.minPrice ?? 0;
  const pence = Math.round(Number(pounds) * 100);
  return Math.max(50, pence);
}

export function ChooseVehicleScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'ChooseVehicle'>>();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [submitting, setSubmitting] = useState(false);
  const [loadErrorText, setLoadErrorText] = useState<string | null>(null);
  const isAuthed = useAuthStore((s) => s.session === 'authed');
  const { data, isLoading, isError, error, refetch, isRefetching } =
    useConsumerBookingPriceVehicles();
  const selectedVehicleId = useDeliveryOrderDraftStore((s) => s.selectedVehicleId);
  const setSelectedVehicleId = useDeliveryOrderDraftStore((s) => s.setSelectedVehicleId);
  const draftPickup = useDeliveryOrderDraftStore((s) => s.pickup);
  const draftDropoff = useDeliveryOrderDraftStore((s) => s.dropoff);
  const syncLocationsFromRows = useDeliveryOrderDraftStore(
    (s) => s.syncLocationsFromRows,
  );
  const pallets = useDeliveryOrderDraftStore((s) => s.pallets);
  const dimensions = useDeliveryOrderDraftStore((s) => s.dimensions);
  const rows = useDeliveryFormStore((s) => s.rows);
  const routeDurationSec = useDeliveryFormStore((s) => s.routeDurationSec);
  const routeDistanceM = useDeliveryFormStore((s) => s.routeDistanceM);
  const tab = useDeliveryFormStore((s) => s.tab);
  const rowPickup = rows.find((r) => r.kind === 'pickup')?.place ?? null;
  const rowDropoff = rows.find((r) => r.kind === 'dropoff')?.place ?? null;
  const pickup = draftPickup ?? rowPickup;
  const dropoff = draftDropoff ?? rowDropoff;

  const queryParamsPreview = useMemo(() => {
    if (!pickup || !dropoff) return null;
    const params = buildConsumerBookingPriceParams({
      pickup,
      dropoff,
      routeDistanceM,
      routeDurationSec,
      tab,
      pallets,
      dimensions,
    });
    return consumerBookingPriceQueryRecord(params);
  }, [pickup, dropoff, routeDistanceM, routeDurationSec, tab, pallets, dimensions]);

  const routeReady = Boolean(
    pickup?.address &&
    dropoff?.address &&
    Number.isFinite(pickup.lat) &&
    Number.isFinite(pickup.lng) &&
    Number.isFinite(dropoff.lat) &&
    Number.isFinite(dropoff.lng),
  );

  useEffect(() => {
    if ((draftPickup && draftDropoff) || !rowPickup || !rowDropoff) return;
    syncLocationsFromRows(rows, tab);
  }, [
    draftDropoff,
    draftPickup,
    rowDropoff,
    rowPickup,
    rows,
    syncLocationsFromRows,
    tab,
  ]);

  const errorDetail = useMemo(
    () => (error ? summarizeConsumerBookingPriceError(error) : ''),
    [error],
  );

  const styles = useMemo(
    () =>
      StyleSheet.create({
        safe: { flex: 1, backgroundColor: colors.background },
        center: {
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          padding: spacing.lg,
          gap: spacing.md,
        },
        err: {
          fontSize: typography.fontSize.md,
          color: colors.textSecondary,
          textAlign: 'center',
        },
        retry: {
          paddingVertical: spacing.sm,
          paddingHorizontal: spacing.lg,
          borderRadius: 10,
          backgroundColor: colors.primary,
        },
        retryTxt: { color: colors.onPrimary, fontWeight: '700' },
        list: { padding: spacing.lg, paddingBottom: spacing.xl },
        ctaWrap: {
          padding: spacing.lg,
          paddingBottom: spacing.md,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: colors.border,
          backgroundColor: colors.surface,
        },
        cta: {
          backgroundColor: colors.primary,
          paddingVertical: spacing.md,
          borderRadius: 12,
          alignItems: 'center',
          opacity: 1,
        },
        ctaDisabled: { opacity: 0.45 },
        ctaTxt: {
          color: colors.onPrimary,
          fontSize: typography.fontSize.md,
          fontWeight: typography.fontWeight.bold,
          letterSpacing: 0.5,
        },
        debugUrl: {
          fontSize: typography.fontSize.sm,
          color: colors.muted,
          textAlign: 'center',
          marginBottom: spacing.sm,
        },
        debugBlock: {
          alignSelf: 'stretch',
          maxHeight: 220,
          backgroundColor: colors.surface,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: colors.border,
          padding: spacing.md,
        },
        debugLabel: {
          fontSize: typography.fontSize.sm,
          fontWeight: '700',
          color: colors.textSecondary,
          marginBottom: spacing.xs,
        },
        debugMono: {
          fontSize: 12,
          lineHeight: 17,
          color: colors.textPrimary,
          fontFamily: Platform.select({
            ios: 'Menlo',
            android: 'monospace',
            default: 'monospace',
          }),
        },
        errOverlayHost: {
          ...StyleSheet.absoluteFill,
          zIndex: 2147483000,
          ...Platform.select({
            android: { elevation: 64 },
            default: {},
          }),
        },
        errGhRoot: { flex: 1 },
        errDim: {
          flex: 1,
          backgroundColor: 'rgba(0,0,0,0.45)',
          justifyContent: 'center',
          padding: spacing.lg,
        },
        errCardWrap: { width: '100%', maxWidth: 520, alignSelf: 'center' },
        errCard: {
          backgroundColor: colors.surface,
          borderRadius: 16,
          padding: spacing.lg,
          gap: spacing.sm,
        },
        errTitle: {
          fontSize: typography.fontSize.lg,
          fontWeight: '800',
          color: colors.textPrimary,
        },
        errBody: {
          fontSize: typography.fontSize.md,
          color: colors.textSecondary,
          lineHeight: 22,
        },
        errBtn: {
          marginTop: spacing.md,
          backgroundColor: colors.primary,
          minHeight: 48,
          paddingVertical: spacing.md,
          borderRadius: 12,
          alignItems: 'center',
          justifyContent: 'center',
        },
        errBtnTxt: {
          color: colors.onPrimary,
          fontWeight: '700',
          fontSize: typography.fontSize.md,
        },
        guestPreview: {
          flex: 1,
        },
        guestPreviewList: {
          padding: spacing.lg,
          paddingBottom: spacing.xl * 3,
        },
        guestOverlay: {
          ...StyleSheet.absoluteFill,
          justifyContent: 'center',
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.xl,
        },
        guestScrim: {
          ...StyleSheet.absoluteFill,
          backgroundColor: colors.background + '99',
        },
      }),
    [colors],
  );

  const onRequest = useCallback(async () => {
    const id = useDeliveryOrderDraftStore.getState().selectedVehicleId;
    const list = data ?? [];
    const v = list.find((x) => x.id === id);
    if (!v) {
      Alert.alert('Select a vehicle', 'Choose one of the options above.');
      return;
    }
    if (!env.stripePublishableKey) {
      Alert.alert(
        'Payments',
        'Stripe is not configured. Add EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY to your .env and rebuild the app.',
      );
      return;
    }
    if (!isAuthed) {
      navigation.navigate('SignUp', { returnTo: 'ChooseVehicle' });
      return;
    }

    const draft = useDeliveryOrderDraftStore.getState();
    if (!draft.pickup || !draft.dropoff) {
      Alert.alert('Missing addresses', 'Go back and complete pickup and dropoff.');
      return;
    }
    const phoneLocal = draft.recipientPhoneLocal.replace(/\s/g, '');
    if (!draft.recipientName.trim() || phoneLocal.length < 6) {
      Alert.alert('Recipient required', 'Go back and add recipient name and phone.');
      return;
    }
    if (!isValidRecipientPhone(draft.recipientDialCode, phoneLocal)) {
      Alert.alert(
        'Invalid phone number',
        'Enter a valid phone number for the selected country. The driver needs it to reach the recipient.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Review Phone',
            onPress: () => navigation.navigate('RecipientDetails'),
          },
        ],
      );
      return;
    }

    const { rows, tab, routeDurationSec } = useDeliveryFormStore.getState();

    const scheduleOrderError = getScheduledPickupDropoffOrderError(tab, rows);
    if (scheduleOrderError) {
      setLoadErrorText(scheduleOrderError);
      return;
    }

    setSubmitting(true);
    try {
      const payload = buildDropyouLoadPayload({
        tab,
        rows,
        routeDurationSec,
        pickup: draft.pickup,
        dropoff: draft.dropoff,
        pallets: draft.pallets,
        dimensions: draft.dimensions,
        contentImageKeys: draft.contentImageKeys,
        vehicle: v,
        recipientName: draft.recipientName,
        recipientCompany: draft.recipientCompany,
        recipientDialCode: draft.recipientDialCode,
        recipientPhoneLocal: draft.recipientPhoneLocal,
        recipientNotes: draft.recipientNotes,
      });

      const repostId = route.params?.repositBookingId;
      if (repostId) {
        // Repost flow: reuse the edited addresses, schedule, vehicle, and
        // recipient details gathered through the normal booking screens.
        const repostBody: RepostBookingBody = {
          pickUpDate: payload.pickUpDate,
          pickupTime: payload.pickupTime,
          dropOffDate: payload.dropOffDate,
          dropoffTime: payload.dropoffTime,
          pickUpAddress: payload.pickUpAddress,
          dropOffAddress: payload.dropOffAddress,
          vehicle: payload.vehicle,
          recipientNotes: payload.recipient?.notes,
          phone: payload.recipient?.phone,
        };

        const repostResponse = await repostBooking(repostId, repostBody);
        const newLoadId = extractLoadIdFromRepostResponse(repostResponse) ?? repostId;
        if (newLoadId) notifyLoadCreatedForQuotes(newLoadId);
        useDeliveryOrderDraftStore
          .getState()
          .setCreatedLoadIds({ loadId: newLoadId, bookingId: repostId });
        const amountPence = vehicleQuoteToAmountPence(v);
        captureSafe('booking_reposted', {
          load_id: newLoadId,
          booking_id: repostId,
          vehicle_name: v.name,
          amount_pence: amountPence,
          amount_gbp: amountPence / 100,
        });
        navigation.navigate('ChooseQuotes', {
          loadId: newLoadId,
          bookingId: repostId,
          amountPence,
          vehicleName: v.name,
        });
        return;
      }

      const { loadId, bookingId } = await createDropyouLoad(payload);
      useDeliveryOrderDraftStore.getState().setCreatedLoadIds({ loadId, bookingId });
      const amountPence = vehicleQuoteToAmountPence(v);
      captureSafe('load_created', {
        load_id: loadId,
        booking_id: bookingId,
        vehicle_name: v.name,
        amount_pence: amountPence,
        amount_gbp: amountPence / 100,
      });
      navigation.navigate('ChooseQuotes', {
        loadId,
        bookingId: bookingId ?? undefined,
        amountPence,
        vehicleName: v.name,
      });
    } catch (e) {
      if (isAxiosError(e)) {
        console.warn('[ChooseVehicle] create load failed HTTP', e.response?.status);
        try {
          console.warn(
            '[ChooseVehicle] create load response.data (full)',
            e.response?.data != null
              ? JSON.stringify(e.response.data, null, 2)
              : '(no body)',
          );
        } catch {
          console.warn(
            '[ChooseVehicle] create load response.data (non-JSONable)',
            e.response?.data,
          );
        }
      } else {
        console.warn('[ChooseVehicle] create load failed (non-HTTP)', e);
      }
      setLoadErrorText(summarizeDropyouLoadError(e));
    } finally {
      setSubmitting(false);
    }
  }, [data, isAuthed, navigation, route.params?.repositBookingId]);

  const renderItem = useCallback(
    ({ item }: { item: DeliveryVehicleDto }) => (
      <VehicleOptionCard
        vehicle={item}
        selected={item.id === selectedVehicleId}
        onPress={() => {
          setSelectedVehicleId(item.id);
          captureSafe('vehicle_selected', {
            vehicle_id: item.id,
            vehicle_name: item.name,
            min_price_gbp: item.minPrice ?? null,
            max_price_gbp: item.maxPrice ?? null,
          });
        }}
      />
    ),
    [selectedVehicleId, setSelectedVehicleId],
  );

  if (!routeReady) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <View style={styles.center}>
          <Text style={styles.err}>Delivery route is missing.</Text>
          <Text style={styles.err}>
            Go back to the map, select pickup and dropoff again, then continue.
          </Text>
          <Pressable style={styles.retry} onPress={() => navigation.goBack()}>
            <Text style={styles.retryTxt}>Back</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  if (!isAuthed) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <FlatList
          style={styles.guestPreview}
          data={GUEST_VEHICLE_PREVIEW}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <VehicleOptionCard
              vehicle={item}
              selected={item.id === selectedVehicleId}
              onPress={() => setSelectedVehicleId(item.id)}
            />
          )}
          ItemSeparatorComponent={() => <View style={{ height: spacing.md }} />}
          contentContainerStyle={styles.guestPreviewList}
          showsVerticalScrollIndicator={false}
        />
        <View style={styles.guestOverlay} pointerEvents="box-none">
          <View style={styles.guestScrim} pointerEvents="none" />
          <InteractiveEmptyState
            eyebrow="Account required"
            title="Create account to continue booking"
            body="We’ll keep your delivery details ready while you create an account or sign in to continue your booking."
            icon="car-outline"
            primaryAction={{
              label: 'Create account',
              icon: 'person-add-outline',
              onPress: () => navigation.navigate('SignUp', { returnTo: 'ChooseVehicle' }),
            }}
            secondaryAction={{
              label: 'Sign in',
              icon: 'log-in-outline',
              onPress: () => navigation.navigate('SignIn', { returnTo: 'ChooseVehicle' }),
            }}
          />
        </View>
      </SafeAreaView>
    );
  }

  if (isLoading && !data) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <VehicleOptionsSkeleton />
      </SafeAreaView>
    );
  }

  if (isError) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <ScrollView
          contentContainerStyle={[
            styles.center,
            { paddingVertical: spacing.lg, flexGrow: 1 },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.err}>Could not load vehicles.</Text>
          <Text style={styles.debugUrl}>{BOOKING_PRICE_URL}</Text>
          <View style={styles.debugBlock}>
            <Text style={styles.debugLabel}>Request query params</Text>
            <Text style={styles.debugMono} selectable>
              {queryParamsPreview ? JSON.stringify(queryParamsPreview, null, 2) : '—'}
            </Text>
          </View>
          <View style={[styles.debugBlock, { marginTop: spacing.md, maxHeight: 280 }]}>
            <Text style={styles.debugLabel}>Server / network error</Text>
            <Text style={styles.debugMono} selectable>
              {errorDetail || 'Unknown error'}
            </Text>
          </View>
          <Pressable
            style={[styles.retry, { marginTop: spacing.lg }]}
            onPress={() => refetch()}
          >
            <Text style={styles.retryTxt}>Try again</Text>
          </Pressable>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const list = data ?? [];

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <FlatList
        data={list}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        contentContainerStyle={list.length === 0 ? { flexGrow: 1 } : styles.list}
        ItemSeparatorComponent={() => <View style={{ height: spacing.md }} />}
        refreshControl={
          <RefreshControl
            refreshing={isRefetching}
            onRefresh={async () => {
              await refetch();
            }}
            tintColor={colors.primary}
          />
        }
        ListEmptyComponent={
          <InteractiveEmptyState
            eyebrow="Route checked"
            title="No vehicles available yet"
            body="We could not find a vehicle for this route right now. Adjust the pickup, dropoff, or delivery details and try again."
            icon="car-outline"
            style={{ flex: 1 }}
          />
        }
      />
      <View
        style={[styles.ctaWrap, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}
      >
        <Pressable
          style={[styles.cta, (!selectedVehicleId || submitting) && styles.ctaDisabled]}
          onPress={() => void onRequest()}
          disabled={!selectedVehicleId || submitting}
        >
          {submitting ? (
            <Text style={styles.ctaTxt}>REQUESTING VEHICLE</Text>
          ) : (
            <Text style={styles.ctaTxt}>REQUEST VEHICLE</Text>
          )}
        </Pressable>
      </View>

      {loadErrorText ? (
        <View
          style={styles.errOverlayHost}
          pointerEvents="auto"
          collapsable={false}
          accessibilityViewIsModal
        >
          <GestureHandlerRootView style={styles.errGhRoot}>
            <Pressable
              style={styles.errDim}
              onPress={() => setLoadErrorText(null)}
              accessibilityLabel="Dismiss error"
            >
              <View style={styles.errCardWrap} pointerEvents="box-none">
                <Pressable
                  onPress={(ev) => {
                    ev.stopPropagation();
                  }}
                  style={styles.errCard}
                >
                  <Text style={styles.errTitle}>Could not create load</Text>
                  <ScrollView
                    style={{ maxHeight: 280 }}
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator
                  >
                    <Text style={styles.errBody} selectable>
                      {loadErrorText}
                    </Text>
                  </ScrollView>
                  <Pressable
                    style={styles.errBtn}
                    onPress={() => setLoadErrorText(null)}
                    accessibilityRole="button"
                    accessibilityLabel="OK"
                  >
                    <Text style={styles.errBtnTxt}>OK</Text>
                  </Pressable>
                </Pressable>
              </View>
            </Pressable>
          </GestureHandlerRootView>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

function VehicleOptionsSkeleton() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isNarrow = width < 370;
  const artWidth = isNarrow ? 58 : 72;
  const artHeight = isNarrow ? 40 : 48;
  const styles = useMemo(
    () =>
      StyleSheet.create({
        screen: {
          flex: 1,
          backgroundColor: colors.background,
        },
        list: {
          padding: spacing.lg,
          gap: spacing.md,
        },
        card: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: isNarrow ? spacing.sm : spacing.md,
          padding: spacing.md,
          borderRadius: 12,
          borderWidth: 2,
          borderColor: colors.border,
          backgroundColor: colors.surface,
        },
        art: {
          width: artWidth,
          height: artHeight,
        },
        body: {
          flex: 1,
          minWidth: 0,
          gap: 6,
        },
        ctaWrap: {
          marginTop: 'auto',
          padding: spacing.lg,
          paddingBottom: Math.max(insets.bottom, spacing.md),
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: colors.border,
          backgroundColor: colors.surface,
        },
      }),
    [
      artHeight,
      artWidth,
      colors.background,
      colors.border,
      colors.surface,
      insets.bottom,
      isNarrow,
    ],
  );

  return (
    <View style={styles.screen}>
      <View style={styles.list}>
        {[0, 1, 2, 3].map((item) => (
          <View key={item} style={styles.card}>
            <Skeleton width={artWidth} height={artHeight} radius={10} />
            <View style={styles.body}>
              <Skeleton width={item === 1 ? '52%' : '44%'} height={18} radius={7} />
              <Skeleton width={item === 2 ? '62%' : '72%'} height={14} radius={7} />
              <Skeleton width={item === 2 ? '46%' : '58%'} height={18} radius={7} />
              <Skeleton width="34%" height={13} radius={7} />
            </View>
          </View>
        ))}
      </View>
      <View style={styles.ctaWrap}>
        <Skeleton width="100%" height={50} radius={12} />
      </View>
    </View>
  );
}
