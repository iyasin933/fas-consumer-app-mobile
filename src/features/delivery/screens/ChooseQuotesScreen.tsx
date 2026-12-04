import { useNavigation } from '@react-navigation/native';
import type {
  NativeStackNavigationProp,
  NativeStackScreenProps,
} from '@react-navigation/native-stack';
import { isAxiosError } from 'axios';
import { Ionicons } from '@expo/vector-icons';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  LinearTransition,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { acceptDropyouQuote } from '@/features/delivery/api/dropyouAcceptQuoteApi';
import { CopyableText } from '@/shared/components/CopyableText';
import { cancelDropyouBooking } from '@/features/delivery/api/dropyouCancelBookingApi';
import { captureSafe } from '@/services/posthog';
import { DropyouQuoteCard } from '@/features/delivery/components/DropyouQuoteCard';
import { FindingDriversMap } from '@/features/delivery/components/FindingDriversMap';
import { summarizePaymentApiError } from '@/features/delivery/api/deliveryPaymentApi';
import { useLoadQuotesSocket } from '@/features/delivery/providers/LoadQuotesSocketProvider';
import type { LoadQuoteRow } from '@/features/delivery/socket/loadQuotesSocket.types';
import { useDeliveryOrderDraftStore } from '@/features/delivery/store/deliveryOrderDraftStore';
import {
  useLoadQuotesForLoad,
  useLoadQuotesStore,
} from '@/features/delivery/store/loadQuotesStore';
import {
  majorToPence,
  parseDropyouQuoteCardModel,
} from '@/features/delivery/utils/dropyouQuoteCardData';
import { useDeliveryFormStore } from '@/features/map/store/deliveryFormStore';
import { useTheme } from '@/hooks/useTheme';
import { ROUTE_MARKER_COLORS } from '@/shared/theme/routeMarkers';
import { spacing } from '@/shared/theme/spacing';
import { typography } from '@/shared/theme/typography';
import type { AppStackParamList } from '@/types/navigation.types';

type Props = NativeStackScreenProps<AppStackParamList, 'ChooseQuotes'>;

function formatReceivedAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

/** Best-effort line from unknown socket payload (TEG / legacy). */
function quoteSummaryLine(raw: unknown): string | null {
  if (raw == null || typeof raw !== 'object') return null;
  const top = raw as Record<string, unknown>;
  const quote =
    top.quote && typeof top.quote === 'object'
      ? (top.quote as Record<string, unknown>)
      : null;
  const o = quote ?? top;
  const bits: string[] = [];
  for (const key of [
    'price',
    'amount',
    'total',
    'carrierName',
    'carrier',
    'name',
    'driverName',
  ]) {
    const v = o[key];
    if (v != null && typeof v !== 'object') bits.push(String(v));
  }
  return bits.length ? bits.join(' · ') : null;
}

const headerBackStyles = StyleSheet.create({
  button: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: -8,
  },
  text: {
    fontSize: 17,
    fontWeight: '400',
    marginLeft: -4,
  },
});

export function ChooseQuotesScreen({ route }: Props) {
  const { colors } = useTheme();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<AppStackParamList>>();
  const quoteListRef = useRef<FlatList<LoadQuoteRow> | null>(null);
  const latestQuoteKeyRef = useRef<string | null>(null);
  const { loadId, bookingId: routeBookingId, vehicleName, amountPence } = route.params;
  const baselinePriceMajor = amountPence / 100;
  const pickup = useDeliveryOrderDraftStore((s) => s.pickup);
  const dropoff = useDeliveryOrderDraftStore((s) => s.dropoff);

  const quotes = useLoadQuotesForLoad(loadId);
  const { isConnected, unsubscribeFromLoad } = useLoadQuotesSocket();
  const [acceptingKey, setAcceptingKey] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const progress = useSharedValue(0);
  const sheetHeight = useSharedValue(360);
  const sheetDragStart = useSharedValue(360);
  const pickupCoords = useMemo(
    () => (pickup ? { latitude: pickup.lat, longitude: pickup.lng } : null),
    [pickup],
  );
  const dropoffCoords = useMemo(
    () => (dropoff ? { latitude: dropoff.lat, longitude: dropoff.lng } : null),
    [dropoff],
  );

  const goHome = useCallback(() => {
    navigation.reset({
      index: 0,
      routes: [{ name: 'MainTabs', params: { screen: 'HomeMain' } }],
    });
  }, [navigation]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerBackVisible: false,
      gestureEnabled: false,
      headerLeft: () => (
        <Pressable
          onPress={goHome}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Back to home"
          style={headerBackStyles.button}
        >
          <Ionicons name="chevron-back" size={30} color={colors.textPrimary} />
          <Text style={[headerBackStyles.text, { color: colors.textPrimary }]}>Home</Text>
        </Pressable>
      ),
    });
  }, [colors.textPrimary, goHome, navigation]);

  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', (event) => {
      const type = event.data.action.type;
      if (type !== 'GO_BACK' && type !== 'POP' && type !== 'POP_TO_TOP') return;

      event.preventDefault();
      goHome();
    });

    return unsubscribe;
  }, [goHome, navigation]);

  const sortedQuotes = useMemo(
    () =>
      [...quotes].sort((a, b) => {
        const qa = parseDropyouQuoteCardModel(a, routeBookingId, baselinePriceMajor);
        const qb = parseDropyouQuoteCardModel(b, routeBookingId, baselinePriceMajor);
        const aCancelled = qa?.status.toUpperCase() === 'CANCELLED';
        const bCancelled = qb?.status.toUpperCase() === 'CANCELLED';
        if (aCancelled !== bCancelled) return aCancelled ? 1 : -1;
        return new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime();
      }),
    [baselinePriceMajor, quotes, routeBookingId],
  );
  const latestQuoteKey = sortedQuotes[0]
    ? `${sortedQuotes[0].loadId}:${sortedQuotes[0].quoteId}:${sortedQuotes[0].receivedAt}`
    : null;
  const drawerSidePadding = windowWidth < 380 ? spacing.md : spacing.lg;
  const sheetSnaps = useMemo(() => {
    const collapsed = Math.max(176, Math.min(212, windowHeight * 0.22));
    const normal =
      sortedQuotes.length > 0
        ? Math.max(330, Math.min(420, windowHeight * 0.44))
        : Math.max(300, Math.min(350, windowHeight * 0.39));
    const expanded = Math.max(normal + 100, windowHeight * 0.78);
    return { collapsed, normal, expanded };
  }, [sortedQuotes.length, windowHeight]);

  useEffect(() => {
    sheetHeight.value = withTiming(sheetSnaps.normal, {
      duration: 260,
      easing: Easing.out(Easing.cubic),
    });
  }, [sheetHeight, sheetSnaps.normal]);

  const sheetStyle = useAnimatedStyle(() => ({
    height: sheetHeight.value,
  }));

  const drawerPan = useMemo(
    () =>
      Gesture.Pan()
        .onBegin(() => {
          sheetDragStart.value = sheetHeight.value;
        })
        .onUpdate((event) => {
          const next = sheetDragStart.value - event.translationY;
          sheetHeight.value = Math.max(
            sheetSnaps.collapsed,
            Math.min(sheetSnaps.expanded, next),
          );
        })
        .onEnd((event) => {
          const projected = sheetHeight.value - event.velocityY * 0.08;
          const snaps = [sheetSnaps.collapsed, sheetSnaps.normal, sheetSnaps.expanded];
          let nearest = snaps[0];
          let nearestDistance = Math.abs(projected - nearest);
          for (let i = 1; i < snaps.length; i += 1) {
            const distance = Math.abs(projected - snaps[i]);
            if (distance < nearestDistance) {
              nearest = snaps[i];
              nearestDistance = distance;
            }
          }
          sheetHeight.value = withTiming(nearest, {
            duration: 240,
            easing: Easing.out(Easing.cubic),
          });
        }),
    [
      sheetDragStart,
      sheetHeight,
      sheetSnaps.collapsed,
      sheetSnaps.expanded,
      sheetSnaps.normal,
    ],
  );

  const onToggleDrawer = useCallback(() => {
    const midpoint = (sheetSnaps.collapsed + sheetSnaps.expanded) / 2;
    const next =
      sheetHeight.value > midpoint ? sheetSnaps.collapsed : sheetSnaps.expanded;
    sheetHeight.value = withTiming(next, {
      duration: 260,
      easing: Easing.out(Easing.cubic),
    });
  }, [sheetHeight, sheetSnaps.collapsed, sheetSnaps.expanded]);

  useEffect(() => {
    progress.value = withRepeat(
      withTiming(1, { duration: 1700, easing: Easing.inOut(Easing.cubic) }),
      -1,
      false,
    );
  }, [progress]);

  useEffect(() => {
    if (!latestQuoteKey) {
      latestQuoteKeyRef.current = null;
      return;
    }
    if (latestQuoteKeyRef.current && latestQuoteKeyRef.current !== latestQuoteKey) {
      requestAnimationFrame(() => {
        quoteListRef.current?.scrollToOffset({ offset: 0, animated: true });
      });
    }
    latestQuoteKeyRef.current = latestQuoteKey;
  }, [latestQuoteKey]);

  const progressFillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: `${interpolate(progress.value, [0, 1], [-100, 170])}%` }],
  }));

  const styles = useMemo(
    () =>
      StyleSheet.create({
        safe: { flex: 1, backgroundColor: colors.background },
        quoteOverlay: {
          position: 'absolute',
          top: spacing.md,
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 8,
          elevation: 8,
        },
        quoteOverlayContent: {
          paddingHorizontal: drawerSidePadding,
          paddingTop: spacing.xs,
          paddingBottom: sheetSnaps.collapsed + 96 + Math.max(insets.bottom, spacing.lg),
          gap: spacing.sm,
        },
        sheet: {
          marginTop: -8,
          borderTopLeftRadius: 28,
          borderTopRightRadius: 28,
          backgroundColor: colors.background,
          overflow: 'hidden',
          zIndex: 20,
          elevation: 20,
        },
        handle: {
          alignSelf: 'center',
          width: 54,
          height: 5,
          borderRadius: 999,
          backgroundColor: colors.border,
          marginTop: 7,
          marginBottom: spacing.xs,
        },
        statusHeader: {
          paddingHorizontal: spacing.lg,
          gap: spacing.xs,
          paddingBottom: spacing.xs,
        },
        statusTitle: {
          color: colors.textPrimary,
          fontSize: 21,
          fontWeight: '700',
          letterSpacing: 0,
        },
        statusBody: {
          color: colors.textSecondary,
          fontSize: 13,
          lineHeight: 18,
        },
        bookingMeta: {
          color: colors.textSecondary,
          fontSize: 12,
          lineHeight: 17,
          fontWeight: '600',
        },
        errorMessage: {
          color: colors.danger,
          fontSize: 13,
          lineHeight: 18,
        },
        locationsWrap: {
          gap: spacing.xs,
          paddingTop: spacing.xs,
        },
        disabledInput: {
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: 48,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surface,
          paddingHorizontal: spacing.md,
          gap: spacing.sm,
        },
        disabledInputText: {
          flex: 1,
          color: colors.textPrimary,
          fontSize: typography.fontSize.sm,
          fontWeight: '600',
        },
        disabledInputMuted: {
          color: colors.textSecondary,
        },
        cancelButton: {
          minHeight: 54,
          borderRadius: 16,
          borderWidth: 1.5,
          borderColor: colors.danger,
          backgroundColor: 'transparent',
          paddingHorizontal: spacing.md,
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'row',
          gap: 8,
        },
        cancelButtonPressed: {
          backgroundColor: colors.danger + '12',
        },
        cancelText: {
          color: colors.danger,
          fontSize: typography.fontSize.md,
          fontWeight: '700',
        },
        progressTrack: {
          height: 5,
          borderRadius: 999,
          backgroundColor: colors.border,
          overflow: 'hidden',
          marginTop: 2,
        },
        progressFill: {
          width: '46%',
          height: '100%',
          borderRadius: 999,
          backgroundColor: colors.primary,
        },
        drawerContent: {
          paddingHorizontal: drawerSidePadding,
          paddingBottom: 96 + insets.bottom,
          gap: spacing.sm,
        },
        stickyCancelFooter: {
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          paddingHorizontal: spacing.lg,
          paddingTop: spacing.sm,
          paddingBottom: Math.max(insets.bottom, spacing.md),
          backgroundColor: colors.background,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: colors.border,
          zIndex: 40,
          elevation: 40,
        },
        empty: {
          alignItems: 'center',
          paddingVertical: 0,
        },
        emptyTitle: {
          fontSize: typography.fontSize.lg,
          fontWeight: '700',
          color: colors.textPrimary,
          textAlign: 'center',
        },
        emptyBody: {
          fontSize: typography.fontSize.md,
          color: colors.textSecondary,
          textAlign: 'center',
          lineHeight: 22,
        },
        card: {
          backgroundColor: colors.surface,
          borderRadius: 14,
          padding: spacing.md,
          borderWidth: 1,
          borderColor: colors.border,
          gap: spacing.sm,
        },
        cardTitle: {
          fontSize: typography.fontSize.md,
          fontWeight: '600',
          color: colors.textPrimary,
        },
        cardLine: { fontSize: typography.fontSize.sm, color: colors.textSecondary },
        sourcePill: {
          alignSelf: 'flex-start',
          paddingHorizontal: spacing.sm,
          paddingVertical: 4,
          borderRadius: 8,
          backgroundColor: colors.primary + '22',
        },
        sourceTxt: { fontSize: 12, fontWeight: '600', color: colors.primary },
      }),
    [colors, drawerSidePadding, insets.bottom, sheetSnaps.collapsed],
  );

  const acceptQuoteNow = useCallback(
    async (model: NonNullable<ReturnType<typeof parseDropyouQuoteCardModel>>) => {
      const key = `${model.loadId}:${model.quoteId}`;
      setAcceptingKey(key);
      try {
        if (__DEV__) {
          console.log('[ChooseQuotes] accepting quote', {
            loadId: model.loadId,
            bookingId: model.bookingId,
            quoteId: model.quoteId,
            carrierName: model.companyName,
            quoteOwnerId: model.quoteOwnerId,
            quoteOwnerPhone: model.quoteOwnerPhone,
            agreedRate: model.agreedRate,
            price: model.price,
            currency: model.currency,
          });
        }
        await acceptDropyouQuote(model.bookingId, model.quoteId);
        captureSafe('quote_accepted', {
          load_id: model.loadId,
          booking_id: model.bookingId,
          quote_id: model.quoteId,
          carrier_name: model.companyName,
          vehicle_type: model.vehicleType || vehicleName,
          price: model.price,
          currency: model.currency,
        });
        navigation.navigate('DeliveryPayment', {
          backTitle: 'Quotes',
          amountPence: majorToPence(model.price, model.currency),
          vehicleName: model.vehicleType || vehicleName,
          loadId: model.loadId,
          bookingId: model.bookingId,
          quoteId: model.quoteId,
          carrierName: model.companyName,
          quoteOwnerId: model.quoteOwnerId ?? undefined,
          quoteOwnerPhone: model.quoteOwnerPhone ?? undefined,
          agreedRate: model.agreedRate ?? undefined,
        });
      } catch (e) {
        if (isAxiosError(e)) {
          console.warn(
            '[ChooseQuotes] accept-quote failed',
            e.config?.method,
            e.config?.url,
            e.response?.status,
            e.response?.data,
          );
        }
        Alert.alert('Quote', summarizePaymentApiError(e));
      } finally {
        setAcceptingKey(null);
      }
    },
    [navigation, vehicleName],
  );

  const onAcceptQuote = useCallback(
    (model: NonNullable<ReturnType<typeof parseDropyouQuoteCardModel>>) => {
      void acceptQuoteNow(model);
    },
    [acceptQuoteNow],
  );

  const cancelBookingNow = useCallback(async () => {
    setCancelling(true);
    try {
      await cancelDropyouBooking(loadId);
      captureSafe('booking_cancelled', {
        load_id: loadId,
        quotes_received: sortedQuotes.length,
      });
      unsubscribeFromLoad(loadId);
      useLoadQuotesStore.getState().reset();
      useDeliveryOrderDraftStore.getState().resetDraft();
      useDeliveryFormStore.getState().resetForm();
      navigation.reset({
        index: 0,
        routes: [{ name: 'MainTabs', params: { screen: 'HomeMain' } }],
      });
    } catch (e) {
      if (isAxiosError(e)) {
        console.warn(
          '[ChooseQuotes] cancel booking failed',
          e.response?.status,
          e.response?.data,
        );
      }
      Alert.alert('Cancel booking', summarizePaymentApiError(e));
    } finally {
      setCancelling(false);
    }
  }, [loadId, navigation, sortedQuotes.length, unsubscribeFromLoad]);

  const onCancelBooking = useCallback(() => {
    Alert.alert('Cancel booking', 'Are you sure you want to cancel this booking?', [
      { text: 'No', style: 'cancel' },
      {
        text: 'Yes',
        style: 'destructive',
        onPress: () => void cancelBookingNow(),
      },
    ]);
  }, [cancelBookingNow]);

  const renderQuote = useCallback(
    (item: LoadQuoteRow) => {
      const parsed = parseDropyouQuoteCardModel(item, routeBookingId, baselinePriceMajor);
      if (parsed) {
        const busy = acceptingKey === `${parsed.loadId}:${parsed.quoteId}`;
        return (
          <Animated.View layout={LinearTransition.springify()}>
            <DropyouQuoteCard
              quote={parsed}
              onAccept={() => void onAcceptQuote(parsed)}
              busy={busy}
            />
          </Animated.View>
        );
      }
      const summary = quoteSummaryLine(item.raw);
      return (
        <Animated.View layout={LinearTransition.springify()} style={styles.card}>
          <View style={styles.sourcePill}>
            <Text style={styles.sourceTxt}>{item.source}</Text>
          </View>
          <Text style={styles.cardTitle}>Quote {item.quoteId}</Text>
          {summary ? <Text style={styles.cardLine}>{summary}</Text> : null}
          <Text style={styles.cardLine}>
            Received {formatReceivedAt(item.receivedAt)}
          </Text>
        </Animated.View>
      );
    },
    [acceptingKey, baselinePriceMajor, onAcceptQuote, routeBookingId, styles],
  );

  const renderOverlayQuote = useCallback(
    ({ item }: { item: LoadQuoteRow }) => renderQuote(item),
    [renderQuote],
  );

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <FindingDriversMap
        loadId={loadId}
        pickup={pickupCoords}
        dropoff={dropoffCoords}
        findingDrivers={sortedQuotes.length === 0}
      />

      {sortedQuotes.length > 0 ? (
        <FlatList
          ref={quoteListRef}
          style={styles.quoteOverlay}
          data={sortedQuotes}
          keyExtractor={(item) => `${item.loadId}:${item.quoteId}:${item.receivedAt}`}
          renderItem={renderOverlayQuote}
          contentContainerStyle={styles.quoteOverlayContent}
          showsVerticalScrollIndicator={false}
          bounces={false}
          alwaysBounceVertical={false}
          overScrollMode="never"
          contentInsetAdjustmentBehavior="never"
        />
      ) : null}

      <Animated.View style={[styles.sheet, sheetStyle]}>
        <GestureDetector gesture={drawerPan}>
          <Pressable onPress={onToggleDrawer} hitSlop={12}>
            <View style={styles.handle} />
          </Pressable>
        </GestureDetector>
        <View style={styles.statusHeader}>
          <Text style={styles.statusTitle}>
            {sortedQuotes.length === 0 ? 'Finding drivers' : 'Select a quote'}
          </Text>
          <View style={styles.progressTrack}>
            <Animated.View style={[styles.progressFill, progressFillStyle]} />
          </View>
          {sortedQuotes.length === 0 ? (
            <Text style={styles.statusBody}>Offers appear automatically.</Text>
          ) : (
            <Text style={styles.statusBody}>
              {sortedQuotes.length} quote{sortedQuotes.length === 1 ? '' : 's'} received
              for {vehicleName}.
            </Text>
          )}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={styles.bookingMeta}>Booking ID: </Text>
            <CopyableText value={loadId} style={styles.bookingMeta} iconSize={13} />
          </View>
          {!isConnected ? (
            <Text style={styles.errorMessage}>
              We’re having trouble connecting to live quotes. Please check your internet
              connection and try again.
            </Text>
          ) : null}
        </View>
        <ScrollView
          contentContainerStyle={styles.drawerContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.locationsWrap}>
            <View style={styles.disabledInput}>
              <Ionicons
                name="location-sharp"
                size={18}
                color={ROUTE_MARKER_COLORS.pickup}
              />
              <Text
                style={[
                  styles.disabledInputText,
                  !pickup?.address && styles.disabledInputMuted,
                ]}
                numberOfLines={1}
              >
                {pickup?.address ?? 'Pickup location'}
              </Text>
              <Ionicons
                name="lock-closed-outline"
                size={16}
                color={colors.textSecondary}
              />
            </View>
            <View style={styles.disabledInput}>
              <Ionicons name="flag" size={17} color={ROUTE_MARKER_COLORS.dropoff} />
              <Text
                style={[
                  styles.disabledInputText,
                  !dropoff?.address && styles.disabledInputMuted,
                ]}
                numberOfLines={1}
              >
                {dropoff?.address ?? 'Dropoff location'}
              </Text>
              <Ionicons
                name="lock-closed-outline"
                size={16}
                color={colors.textSecondary}
              />
            </View>
          </View>
        </ScrollView>
      </Animated.View>

      <View style={styles.stickyCancelFooter}>
        <Pressable
          style={({ pressed }) => [
            styles.cancelButton,
            pressed && styles.cancelButtonPressed,
          ]}
          onPress={onCancelBooking}
          disabled={cancelling}
        >
          {!cancelling ? (
            <Ionicons name="close-circle-outline" size={20} color={colors.danger} />
          ) : null}
          <Text style={styles.cancelText}>
            {cancelling ? 'Cancelling booking' : 'Cancel Booking'}
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}
