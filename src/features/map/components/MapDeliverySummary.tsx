import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo } from 'react';
import {
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { buildDeliveryScheduleSummary } from '@/features/delivery/utils/buildDeliveryScheduleSummary';
import { useMapColors, type MapColors } from '@/features/map/theme/useMapColors';
import type { DeliveryStop, DeliveryTab } from '@/features/map/types';
import { InteractiveEmptyState } from '@/shared/components/InteractiveEmptyState';
import { ROUTE_MARKER_COLORS } from '@/shared/theme/routeMarkers';
import { spacing } from '@/shared/theme/spacing';
import { typography } from '@/shared/theme/typography';

type Props = {
  visible: boolean;
  rows: DeliveryStop[];
  tab: DeliveryTab;
  routeEstimate: string | null;
  onClose: () => void;
  onAddPickup: () => void;
};

const pointIcons = {
  pickup: 'location-sharp',
  stop: 'ellipse-outline',
  dropoff: 'flag',
} as const;

export function MapDeliverySummary({
  visible,
  rows,
  tab,
  routeEstimate,
  onClose,
  onAddPickup,
}: Props) {
  const colors = useMapColors();
  const { width } = useWindowDimensions();
  const narrow = width < 380;
  const styles = useMemo(() => createStyles(colors, narrow), [colors, narrow]);

  useEffect(() => {
    if (!visible) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => listener.remove();
  }, [onClose, visible]);

  if (!visible) return null;

  const hasAddress = rows.some(
    (row) => row.place || (row.isAlsoDropoff && row.extraDropoff),
  );
  const pickup = rows.find((row) => row.kind === 'pickup');
  const pickupSchedule =
    pickup?.dateISO && pickup.window?.fromISO
      ? buildDeliveryScheduleSummary(tab, rows)
      : null;
  let stopNumber = 0;

  return (
    <View style={styles.overlay} accessibilityViewIsModal collapsable={false}>
      <Pressable
        accessible={false}
        onPress={onClose}
        style={[StyleSheet.absoluteFill, { backgroundColor: colors.surfaceOverlay }]}
      />
      <SafeAreaView
        edges={['top', 'bottom']}
        pointerEvents="box-none"
        style={styles.safe}
      >
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text accessibilityRole="header" style={styles.title}>
              Delivery summary
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close delivery summary"
              onPress={onClose}
              style={styles.close}
            >
              <Ionicons name="close" size={22} color={colors.textPrimary} />
            </Pressable>
          </View>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
            {hasAddress ? (
              <>
                <View style={styles.overview}>
                  <Text style={styles.deliveryType}>
                    {tab === 'sameDay' ? 'Same-day delivery' : 'Scheduled delivery'}
                  </Text>
                  {routeEstimate ? (
                    <Text
                      accessibilityLabel={`Estimated route ${routeEstimate}`}
                      style={styles.muted}
                    >
                      {routeEstimate}
                    </Text>
                  ) : null}
                </View>
                {rows.map((row) => {
                  if (row.kind === 'stop') stopNumber += 1;
                  const label =
                    row.kind === 'pickup'
                      ? 'Pickup'
                      : row.kind === 'dropoff'
                        ? 'Drop-off'
                        : `Stop ${stopNumber}`;
                  return (
                    <View key={row.id} style={styles.row}>
                      <Ionicons
                        name={pointIcons[row.kind]}
                        size={narrow ? 16 : 18}
                        color={ROUTE_MARKER_COLORS[row.kind]}
                      />
                      <View style={styles.rowCopy}>
                        <Text style={styles.label}>{label}</Text>
                        <Text style={row.place ? styles.address : styles.muted}>
                          {row.place?.address ?? 'Address needed'}
                        </Text>
                        {row.kind === 'pickup' && row.place && pickupSchedule ? (
                          <Text style={styles.muted}>{pickupSchedule}</Text>
                        ) : null}
                        {row.isAlsoDropoff ? (
                          <Text style={styles.muted}>
                            Drop-off · {row.extraDropoff?.address ?? 'Address needed'}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                  );
                })}
              </>
            ) : (
              <InteractiveEmptyState
                compact
                icon="map-outline"
                title="No addresses added"
                body="Add a pickup address to start your route."
                primaryAction={{ label: 'Add pickup', onPress: onAddPickup }}
              />
            )}
          </ScrollView>
        </View>
      </SafeAreaView>
    </View>
  );
}

function createStyles(colors: MapColors, narrow: boolean) {
  const padding = narrow ? spacing.md : spacing.lg;
  return StyleSheet.create({
    overlay: { ...StyleSheet.absoluteFillObject, zIndex: 2147483000, elevation: 64 },
    safe: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
    sheet: {
      width: '100%',
      maxWidth: 560,
      maxHeight: '88%',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: StyleSheet.hairlineWidth,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: padding,
      paddingVertical: spacing.xs,
      borderBottomColor: colors.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    title: {
      flex: 1,
      color: colors.textPrimary,
      fontSize: typography.fontSize.lg,
      fontWeight: '700',
    },
    close: {
      minWidth: 44,
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },
    scroll: { flexShrink: 1 },
    content: { padding, paddingBottom: spacing.xl, gap: spacing.md },
    overview: {
      backgroundColor: colors.surfaceMuted,
      padding: spacing.sm,
      borderRadius: 12,
      gap: spacing.xs,
    },
    deliveryType: {
      color: colors.textPrimary,
      fontSize: typography.fontSize.sm,
      fontWeight: '700',
    },
    row: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
    rowCopy: { flex: 1, gap: spacing.xs },
    label: {
      color: colors.textPrimary,
      fontSize: typography.fontSize.sm,
      fontWeight: '700',
    },
    address: {
      color: colors.textPrimary,
      fontSize: narrow ? typography.fontSize.sm : typography.fontSize.md,
    },
    muted: {
      color: colors.textSecondary,
      fontSize: narrow ? typography.fontSize.xs : typography.fontSize.sm,
    },
  });
}
