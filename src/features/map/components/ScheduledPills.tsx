import { Ionicons } from '@expo/vector-icons';
import { useCallback, useMemo } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { useScheduleDateTimePicker } from '@/features/map/components/ScheduleDateTimePickerProvider';
import { useDeliveryFormStore } from '@/features/map/store/deliveryFormStore';
import { useMapColors } from '@/features/map/theme/useMapColors';
import type { TimeWindow } from '@/features/map/types';
import {
  endOfDay,
  mergeStopDateTime,
  startOfDay,
} from '@/features/map/utils/deliverySchedule';

type ScheduleRole = 'pickup' | 'stop' | 'dropoff';

type Props = {
  window?: TimeWindow;
  dateISO?: string;
  onWindowChange: (w: TimeWindow | undefined) => void;
  onDateChange: (iso: string | undefined) => void;
  scheduleRole: ScheduleRole;
  disabled?: boolean;
  disabledReason?: string;
  /**
   * For dropoff: earliest instant allowed (pickup + route ETA + buffer).
   * Drives date minimum and post-pick validation.
   */
  minDropoffAt?: Date;
  /**
   * Same-day mode still blocks past dates, but it can be scheduled for a
   * future pickup day.
   */
  sameDay?: boolean;
};

function fmtTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}
function fmtDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function sameCalendarDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function clampDate(date: Date, min: Date, max?: Date): Date {
  if (date.getTime() < min.getTime()) return new Date(min.getTime());
  if (max && date.getTime() > max.getTime()) return new Date(max.getTime());
  return date;
}

function singleInstantWindow(at: Date): TimeWindow {
  const iso = at.toISOString();
  return { fromISO: iso, toISO: iso };
}

function rangeWindow(from: Date, durationMin: number): TimeWindow {
  return {
    fromISO: from.toISOString(),
    toISO: new Date(from.getTime() + durationMin * 60 * 1000).toISOString(),
  };
}

/**
 * Time + date pills. Pickup uses a single exact time (not a from–to range).
 * Pickup/stop cannot be scheduled in the past; date minimum is today.
 */
export function ScheduledPills({
  window,
  dateISO,
  onWindowChange,
  onDateChange,
  scheduleRole,
  disabled,
  disabledReason,
  minDropoffAt,
  sameDay = false,
}: Props) {
  const c = useMapColors();
  const setToast = useDeliveryFormStore((s) => s.setToast);
  const { openPicker } = useScheduleDateTimePicker();

  const isPickup = scheduleRole === 'pickup';
  const isStop = scheduleRole === 'stop';
  const isDropoff = scheduleRole === 'dropoff';
  const noPast = isPickup || isStop;

  const datePickerMin = useMemo(() => {
    const today = startOfDay(new Date());
    if (isDropoff && minDropoffAt) {
      const m = startOfDay(minDropoffAt);
      return m.getTime() > today.getTime() ? m : today;
    }
    return today;
  }, [isDropoff, minDropoffAt]);

  const datePickerMax = useMemo(() => {
    if (!sameDay || !isDropoff || !minDropoffAt) return undefined;
    return endOfDay(minDropoffAt);
  }, [isDropoff, minDropoffAt, sameDay]);

  const timePickerValue = useMemo(() => {
    if (!window) return new Date();
    const merged = mergeStopDateTime(dateISO, window.fromISO);
    if (isDropoff && minDropoffAt && merged < minDropoffAt) return new Date(minDropoffAt);
    if (noPast && merged < new Date()) return new Date();
    return merged;
  }, [window, dateISO, isDropoff, minDropoffAt, noPast]);

  const timePickerMin = useMemo(() => {
    const selectedDate = dateISO ? new Date(dateISO) : new Date();
    const now = new Date();

    if (isDropoff && minDropoffAt && sameCalendarDay(selectedDate, minDropoffAt)) {
      return minDropoffAt;
    }

    if (noPast && sameCalendarDay(selectedDate, now)) {
      return now;
    }

    return undefined;
  }, [dateISO, isDropoff, minDropoffAt, noPast]);

  const timeLabel = useMemo(() => {
    if (disabled) return isDropoff ? 'ETA pending' : 'Select time';
    if (!window) return 'Select time';
    if (isPickup) return fmtTime(window.fromISO);
    return `${fmtTime(window.fromISO)} – ${fmtTime(window.toISO)}`;
  }, [disabled, isDropoff, window, isPickup]);

  const handleTimeConfirm = useCallback(
    (picked: Date) => {
      // Pickup: single instant, not in the past
      if (isPickup) {
        let merged = mergeStopDateTime(dateISO, picked.toISOString());
        const n = new Date();
        if (merged < n) {
          merged = n;
          setToast(
            'Pickup cannot be in the past — set to the earliest time available now.',
          );
        }
        onWindowChange(singleInstantWindow(merged));
        return;
      }

      // Dropoff: logistics floor + 30‑min window
      if (isDropoff && minDropoffAt) {
        let from = mergeStopDateTime(dateISO, picked.toISOString());
        if (from < minDropoffAt) {
          from = new Date(minDropoffAt);
          setToast(
            'Adjusted to the earliest valid dropoff (after pickup + drive + 1h buffer).',
          );
          onDateChange(
            new Date(
              from.getFullYear(),
              from.getMonth(),
              from.getDate(),
              12,
              0,
              0,
              0,
            ).toISOString(),
          );
          onWindowChange(rangeWindow(from, 30));
          return;
        }
        onWindowChange(rangeWindow(from, 30));
        return;
      }

      // Stop: 30‑min window, not in the past
      if (isStop) {
        let merged = mergeStopDateTime(dateISO, picked.toISOString());
        const n = new Date();
        if (merged < n) {
          merged = n;
          setToast(
            'Stop time cannot be in the past — set to the earliest time available now.',
          );
        }
        onWindowChange(rangeWindow(merged, 30));
        return;
      }

      // Dropoff without min floor
      const from = mergeStopDateTime(dateISO, picked.toISOString());
      onWindowChange(rangeWindow(from, 30));
    },
    [
      isPickup,
      isDropoff,
      isStop,
      minDropoffAt,
      dateISO,
      onWindowChange,
      onDateChange,
      setToast,
    ],
  );

  const handleDateConfirm = useCallback(
    (picked: Date) => {
      const safeDate = clampDate(picked, datePickerMin, datePickerMax);
      const iso = safeDate.toISOString();

      if (isDropoff && minDropoffAt) {
        const merged = mergeStopDateTime(iso, window?.fromISO);
        if (merged < minDropoffAt) {
          const c = new Date(minDropoffAt);
          setToast(
            'Adjusted to the earliest valid dropoff (after pickup + drive + 1h buffer).',
          );
          onDateChange(
            new Date(
              c.getFullYear(),
              c.getMonth(),
              c.getDate(),
              12,
              0,
              0,
              0,
            ).toISOString(),
          );
          onWindowChange(rangeWindow(c, 30));
          return;
        }
      }

      onDateChange(iso);

      if (!window?.fromISO || !noPast) return;

      const merged = mergeStopDateTime(iso, window.fromISO);
      if (merged >= new Date()) return;

      const n = new Date();
      setToast('Time updated — scheduled time cannot be in the past.');
      if (isPickup) {
        onWindowChange(singleInstantWindow(n));
      } else if (isStop) {
        onWindowChange(rangeWindow(n, 30));
      }
    },
    [
      datePickerMax,
      datePickerMin,
      isDropoff,
      isPickup,
      isStop,
      minDropoffAt,
      window?.fromISO,
      noPast,
      onDateChange,
      onWindowChange,
      setToast,
    ],
  );

  const selectedDateIsToday = useMemo(() => {
    if (!dateISO) return false;
    return sameCalendarDay(new Date(dateISO), new Date());
  }, [dateISO]);

  const dateLabel = useMemo(() => {
    if (!dateISO) return 'Select Date';
    if (selectedDateIsToday) return 'Today';
    return fmtDate(dateISO);
  }, [dateISO, selectedDateIsToday]);
  const effectiveDateLabel = disabled && isDropoff ? 'After route' : dateLabel;

  const pillBase = {
    borderColor: c.border,
    backgroundColor: c.surface,
  };
  const pillActive = {
    borderColor: c.brandGreen,
    backgroundColor: c.brandGreenSoft,
  };
  const pillDisabled = {
    borderColor: c.border,
    backgroundColor: c.surfaceMuted,
    opacity: 0.72,
  };

  const showDisabledReason = useCallback(() => {
    if (disabledReason) setToast(disabledReason);
  }, [disabledReason, setToast]);

  const { width } = useWindowDimensions();
  const narrow = width < 380;

  const styles = useMemo(
    () =>
      StyleSheet.create({
        row: { flexDirection: 'row', gap: narrow ? 6 : 8, marginTop: narrow ? 10 : 12 },
        pill: {
          flex: 1,
          minHeight: 44,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: narrow ? 4 : 6,
          borderWidth: 1,
          borderRadius: 999,
          paddingVertical: narrow ? 6 : 8,
          paddingHorizontal: narrow ? 8 : 10,
        },
        pillTxt: { fontSize: narrow ? 11 : 12, fontWeight: '600', flexShrink: 1 },
      }),
    [narrow],
  );

  return (
    <View style={styles.row}>
      <Pressable
        style={[styles.pill, window ? pillActive : pillBase, disabled && pillDisabled]}
        hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
        onPress={() => {
          if (disabled) {
            showDisabledReason();
            return;
          }
          openPicker({
            mode: 'time',
            value: timePickerValue,
            minimumDate: timePickerMin,
            title: sameDay && selectedDateIsToday ? 'Pick a time (today)' : 'Pick a time',
            onCancel: () => {},
            onConfirm: handleTimeConfirm,
          });
        }}
        accessibilityLabel="Select time"
        accessibilityState={{ disabled: !!disabled }}
      >
        <Ionicons
          name="time-outline"
          size={14}
          color={disabled ? c.textSecondary : window ? c.brandGreen : c.textSecondary}
        />
        <Text
          style={[
            styles.pillTxt,
            {
              color: disabled ? c.textSecondary : window ? c.brandGreen : c.textSecondary,
            },
          ]}
          numberOfLines={1}
        >
          {timeLabel}
        </Text>
      </Pressable>
      <Pressable
        style={[styles.pill, dateISO ? pillActive : pillBase, disabled && pillDisabled]}
        hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
        onPress={() => {
          if (disabled) {
            showDisabledReason();
            return;
          }
          openPicker({
            mode: 'date',
            value: dateISO ? new Date(dateISO) : datePickerMin,
            minimumDate: datePickerMin,
            maximumDate: datePickerMax,
            title: sameDay ? 'Pick pickup date' : 'Pick a date',
            onCancel: () => {},
            onConfirm: handleDateConfirm,
          });
        }}
        accessibilityLabel="Select date"
        accessibilityState={{ disabled: !!disabled }}
      >
        <Ionicons
          name="calendar-outline"
          size={14}
          color={disabled ? c.textSecondary : dateISO ? c.brandGreen : c.textSecondary}
        />
        <Text
          style={[
            styles.pillTxt,
            {
              color: disabled
                ? c.textSecondary
                : dateISO
                  ? c.brandGreen
                  : c.textSecondary,
            },
          ]}
          numberOfLines={1}
        >
          {effectiveDateLabel}
        </Text>
      </Pressable>
    </View>
  );
}
