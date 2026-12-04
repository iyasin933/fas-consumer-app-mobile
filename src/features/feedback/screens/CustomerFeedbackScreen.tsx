import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useMemo, useState } from 'react';
import {
  Alert,
  Dimensions,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api } from '@/api/client';
import { consumeFeedbackScreenCapture } from '@/features/feedback/feedbackDraft';
import { useAuthStore } from '@/store/authStore';
import { Button } from '@/shared/components/Button';
import { TextField } from '@/shared/components/TextField';
import { useTheme } from '@/hooks/useTheme';
import type { ThemeColors } from '@/shared/theme/colors';
import { spacing } from '@/shared/theme/spacing';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
type SelectedImage = { uri: string; name: string; type: string; size: number };

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.background },
    content: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xl },
    intro: { gap: spacing.xs, marginBottom: spacing.xs },
    title: { color: colors.textPrimary, fontSize: 22, fontWeight: '700' },
    subtitle: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
    card: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: 16,
      padding: spacing.md,
      gap: spacing.sm,
    },
    helper: { color: colors.textSecondary, fontSize: 13, lineHeight: 18 },
    attach: {
      minHeight: 48,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: spacing.md,
      justifyContent: 'center',
    },
    attachText: { color: colors.primary, fontWeight: '600' },
    imageName: { color: colors.textSecondary, fontSize: 12 },
    error: { color: colors.danger, fontSize: 13 },
    footer: {
      paddingHorizontal: spacing.md,
      paddingTop: spacing.sm,
      paddingBottom: spacing.md,
      backgroundColor: colors.background,
    },
  });
}

export function CustomerFeedbackScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const user = useAuthStore((state) => state.user);
  const [description, setDescription] = useState('');
  const [screenCapture] = useState(() => consumeFeedbackScreenCapture());
  const [image, setImage] = useState<SelectedImage | null>(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const chooseImage = useCallback(async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          'Photo access needed',
          'Allow photo library access to attach a screenshot or image.',
        );
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.85,
      });
      const asset = result.canceled ? undefined : result.assets[0];
      if (!asset) return;
      const info = await FileSystem.getInfoAsync(asset.uri);
      const size = asset.fileSize ?? (info.exists && 'size' in info ? info.size : 0);
      if (size >= MAX_FILE_BYTES) {
        Alert.alert('Image is too large', 'Choose an image smaller than 5 MB.');
        return;
      }
      setImage({
        uri: asset.uri,
        name: asset.fileName || `customer-feedback-${Date.now()}.jpg`,
        type: asset.mimeType || 'image/jpeg',
        size,
      });
      setError('');
    } catch {
      Alert.alert('Could not attach image', 'Please try selecting the image again.');
    }
  }, []);

  const submit = useCallback(async () => {
    const trimmed = description.trim();
    if (trimmed.length < 3) {
      setError('Please describe your suggestion or experience.');
      return;
    }
    if (trimmed.length > 2000) {
      setError('Keep your message under 2,000 characters.');
      return;
    }
    setError('');
    setSubmitting(true);
    const form = new FormData();
    form.append('description', trimmed);
    form.append('reportType', 'IMPROVEMENT');
    form.append(
      'systemState',
      JSON.stringify({
        platform: Platform.OS,
        app: 'CONSUMER_APP',
        appVersion:
          Constants.expoConfig?.version ?? Constants.nativeAppVersion ?? 'unknown',
        route: 'Help us improve',
        window: Dimensions.get('window'),
        screen: Dimensions.get('screen'),
        user: {
          id: user?.id ?? null,
          name:
            user?.fullName ??
            ([user?.firstName, user?.lastName].filter(Boolean).join(' ') || null),
          email: user?.email ?? null,
          phone: user?.phone ?? null,
        },
        capturedAt: new Date().toISOString(),
      }),
    );
    if (screenCapture) {
      const captureInfo = await FileSystem.getInfoAsync(screenCapture).catch(() => null);
      const captureSize =
        captureInfo?.exists && 'size' in captureInfo ? captureInfo.size : 0;
      if (!captureSize || captureSize >= MAX_FILE_BYTES) {
        setError(
          'The screen capture is too large to attach. Please add a smaller image instead.',
        );
        setSubmitting(false);
        return;
      }
      form.append('screenshot', {
        uri: screenCapture,
        name: 'customer-screen.jpg',
        type: 'image/jpeg',
      } as unknown as Blob);
    }
    if (image)
      form.append('attachment', {
        uri: image.uri,
        name: image.name,
        type: image.type,
      } as unknown as Blob);
    try {
      await api.post('/driver/report-issue', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      Alert.alert(
        'Thanks for helping us improve',
        'Your feedback has been sent to our team.',
      );
      setDescription('');
      setImage(null);
    } catch {
      Alert.alert('Feedback not sent', 'Please check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  }, [description, image, screenCapture, user]);

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.intro}>
            <Text style={styles.title}>Help us improve</Text>
            <Text style={styles.subtitle}>
              Tell us what went well, what felt difficult, or what you would like us to
              add.
            </Text>
          </View>
          <View style={styles.card}>
            <TextField
              label="Your feedback"
              value={description}
              onChangeText={setDescription}
              placeholder="Share your idea or experience…"
              multiline
              maxLength={2000}
              textAlignVertical="top"
              style={{ minHeight: 160, paddingTop: 14 }}
              accessibilityLabel="Describe your feedback"
            />
            <Text style={styles.helper}>{description.length}/2000 characters</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => void chooseImage()}
              style={styles.attach}
            >
              <Text style={styles.attachText}>
                {image ? 'Change attached image' : 'Add a screenshot or image'}
              </Text>
            </Pressable>
            <Text style={styles.helper}>
              {screenCapture ? 'Current screen will be attached automatically. ' : ''}
              Optional image · JPG, PNG, or WebP · smaller than 5 MB
            </Text>
            {image ? (
              <Text numberOfLines={1} style={styles.imageName}>
                {image.name} · {(image.size / 1024 / 1024).toFixed(1)} MB
              </Text>
            ) : null}
            {image ? (
              <Pressable accessibilityRole="button" onPress={() => setImage(null)}>
                <Text style={styles.error}>Remove image</Text>
              </Pressable>
            ) : null}
            {error ? (
              <Text style={styles.error} accessibilityRole="alert">
                {error}
              </Text>
            ) : null}
          </View>
        </ScrollView>
        <View style={styles.footer}>
          <Button
            title="Send feedback"
            onPress={() => void submit()}
            loading={submitting}
            disabled={description.trim().length < 3}
          />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
