import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useHomeSupportFab } from '@/features/home/hooks/useHomeSupportFab';
import { useTheme } from '@/hooks/useTheme';
import type { ThemeColors } from '@/shared/theme/colors';
import { spacing } from '@/shared/theme/spacing';

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: {
      position: 'absolute',
      right: spacing.md,
      bottom: 96,
      minHeight: 52,
      borderRadius: 26,
      paddingHorizontal: spacing.md,
      alignItems: 'center',
      justifyContent: 'center',
      flexDirection: 'row',
      gap: spacing.xs,
      backgroundColor: colors.primary,
      elevation: 4,
    },
    label: { color: colors.onPrimary, fontWeight: '700', fontSize: 13 },
  });
}

/** Customer-facing feedback shortcut. */
export function HomeSupportFab({
  onPress: onPressOverride,
}: { onPress?: () => void } = {}) {
  const { onPress: navigateToFeedback } = useHomeSupportFab();
  const onPress = onPressOverride ?? navigateToFeedback;
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <Pressable
      style={styles.wrap}
      accessibilityRole="button"
      accessibilityLabel="Help us improve"
      onPress={onPress}
    >
      <View>
        <Ionicons name="chatbubble-ellipses-outline" size={20} color={colors.onPrimary} />
      </View>
      <Text style={styles.label}>Help us improve</Text>
    </Pressable>
  );
}
