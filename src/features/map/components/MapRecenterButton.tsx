import { useMemo } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  Pressable,
  StyleSheet,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '@/hooks/useTheme';
import { spacing } from '@/shared/theme/spacing';

type Props = {
  onPress: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

export function MapRecenterButton({
  onPress,
  accessibilityLabel = 'Recenter map',
  style,
}: Props) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const narrow = width < 380;

  const styles = useMemo(
    () =>
      StyleSheet.create({
        button: {
          position: 'absolute',
          right: spacing.lg,
          bottom: spacing.md,
          width: narrow ? 44 : 48,
          height: narrow ? 44 : 48,
          borderRadius: narrow ? 22 : 24,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: StyleSheet.hairlineWidth,
          shadowColor: '#000',
          shadowOffset: { width: 0, height: 3 },
          shadowOpacity: 0.16,
          shadowRadius: 8,
          elevation: 5,
          zIndex: 30,
        },
        pressed: {
          transform: [{ scale: 0.96 }],
        },
      }),
    [narrow],
  );

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={8}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
        },
        style,
        pressed && [styles.pressed, { backgroundColor: colors.background }],
      ]}
      onPress={onPress}
    >
      <Ionicons name="navigate" size={narrow ? 20 : 22} color={colors.primary} />
    </Pressable>
  );
}
