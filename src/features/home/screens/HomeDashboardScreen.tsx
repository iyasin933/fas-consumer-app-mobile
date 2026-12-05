import { useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { useCallback, useRef, useState, type ReactNode, type Ref } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TurboModuleRegistry, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type ViewShot from 'react-native-view-shot';
import type { ViewShotRef } from 'react-native-view-shot';

import { ActiveJobsBanner } from '@/features/home/components/ActiveJobsBanner';
import { HomeSupportFab } from '@/features/home/components/HomeSupportFab';
import { setFeedbackScreenCapture } from '@/features/feedback/feedbackDraft';
import { useAuthStore } from '@/store/authStore';
import { HomeOffersSection } from '@/features/home/components/HomeOffersSection';
import { HomePromoBanner } from '@/features/home/components/HomePromoBanner';
import { HomeSearchHeader } from '@/features/home/components/HomeSearchHeader';
import { HomeServiceGrid } from '@/features/home/components/HomeServiceGrid';
import { PlacesAutocompleteModal } from '@/features/map/components/PlacesAutocompleteModal';
import { useCurrentLocation } from '@/features/map/hooks/useCurrentLocation';
import {
  fetchPlaceDetails,
  PlacesDetailsError,
  type PlaceSuggestion,
} from '@/features/map/hooks/usePlacesAutocomplete';
import { useReverseGeocode } from '@/features/map/hooks/useReverseGeocode';
import { useTheme } from '@/hooks/useTheme';
import { spacing } from '@/shared/theme/spacing';
import type { MainTabParamList, MapScreenPickedPlace } from '@/types/navigation.types';

// Importing ViewShot throws if the installed native build predates the module.
const FeedbackCaptureView: typeof ViewShot | null = TurboModuleRegistry?.get('RNViewShot')
  ? require('react-native-view-shot').default
  : null;

function FeedbackCaptureFrame({
  captureRef,
  children,
}: {
  captureRef: Ref<ViewShotRef>;
  children: ReactNode;
}) {
  if (!FeedbackCaptureView) return <View style={styles.root}>{children}</View>;

  return (
    <FeedbackCaptureView
      ref={captureRef}
      options={{ format: 'jpg', quality: 0.6 }}
      style={styles.root}
    >
      {children}
    </FeedbackCaptureView>
  );
}

/** Main “home” feed (tabs add their own `HomeBottomNavigation`). */
export function HomeDashboardScreen() {
  const { colors } = useTheme();
  const user = useAuthStore((state) => state.user);
  const phone = typeof user?.phone === 'string' ? user.phone.trim() : '';
  const needsPhone = Boolean(
    user && (!phone || phone.toLowerCase().startsWith('google_')),
  );
  const navigation = useNavigation<BottomTabNavigationProp<MainTabParamList>>();
  const { coords, refresh } = useCurrentLocation(false);
  const { reverse } = useReverseGeocode();

  const [whereToOpen, setWhereToOpen] = useState(false);
  const [resolving, setResolving] = useState(false);
  const inFlightRef = useRef(false);
  const feedbackShotRef = useRef<ViewShotRef>(null);

  const openFeedback = useCallback(async () => {
    let captureUri: string | null = null;
    try {
      captureUri = (await feedbackShotRef.current?.capture?.()) ?? null;
    } catch {
      captureUri = null;
    }
    setFeedbackScreenCapture(captureUri);
    navigation.getParent()?.navigate('CustomerFeedback' as never);
  }, [navigation]);

  const navigateToMapWith = useCallback(
    (place: MapScreenPickedPlace) => {
      navigation.navigate('Map', {
        initialDropoff: place,
        initialSnapIndex: 1,
      });
    },
    [navigation],
  );

  const handlePickSuggestion = useCallback(
    async (s: PlaceSuggestion) => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      setResolving(true);
      try {
        const details = await fetchPlaceDetails(s.placeId);
        navigateToMapWith({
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
      } finally {
        inFlightRef.current = false;
        setResolving(false);
      }
    },
    [navigateToMapWith],
  );

  const handlePickCurrentLocation = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setResolving(true);
    try {
      const pos = coords ?? (await refresh());
      if (!pos) {
        Alert.alert(
          'Location unavailable',
          'Please enable location services and try again.',
        );
        return;
      }
      const rev = await reverse(pos.latitude, pos.longitude);
      navigateToMapWith({
        address:
          rev?.address ?? `${pos.latitude.toFixed(5)}, ${pos.longitude.toFixed(5)}`,
        lat: pos.latitude,
        lng: pos.longitude,
        placeId: rev?.placeId,
      });
    } finally {
      inFlightRef.current = false;
      setResolving(false);
    }
  }, [coords, navigateToMapWith, refresh, reverse]);

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={['top', 'bottom']}
    >
      <FeedbackCaptureFrame captureRef={feedbackShotRef}>
        <HomeSearchHeader
          onOpenWhereTo={() => setWhereToOpen(true)}
          resolving={resolving}
        />
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          {needsPhone ? (
            <View
              style={{
                padding: spacing.md,
                borderRadius: 16,
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.border,
                gap: spacing.sm,
              }}
              testID="google-phone-reminder"
            >
              <View
                style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}
              >
                <View style={{ flex: 1, gap: 4 }}>
                  <Text
                    style={{ color: colors.textPrimary, fontWeight: '700', fontSize: 15 }}
                  >
                    Add your mobile number
                  </Text>
                  <Text
                    style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 18 }}
                  >
                    Google didn’t provide a phone number. Add one in your profile so we
                    can reach you about your deliveries.
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => navigation.navigate('Settings')}
                  style={{ paddingHorizontal: spacing.sm, paddingVertical: spacing.xs }}
                  testID="google-phone-reminder-action"
                >
                  <Text style={{ color: colors.primary, fontWeight: '700' }}>
                    Add number
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : null}
          <HomePromoBanner />
          <ActiveJobsBanner />
          <HomeServiceGrid />
          <HomeOffersSection />
        </ScrollView>

        {/* Render last so stacking is above ScrollView + tab bar region */}
        <PlacesAutocompleteModal
          visible={whereToOpen}
          onClose={() => setWhereToOpen(false)}
          onPickSuggestion={handlePickSuggestion}
          onPickCurrentLocation={handlePickCurrentLocation}
          bias={coords ? { lat: coords.latitude, lng: coords.longitude } : undefined}
          title="Where to?"
        />
        <HomeSupportFab onPress={() => void openFeedback()} />
      </FeedbackCaptureFrame>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  root: { flex: 1 },
  scroll: { flex: 1 },
  content: { paddingBottom: spacing.xl * 3 },
});
