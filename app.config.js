/**
 * Expo dynamic config. Runs at build time (on EAS and on `expo prebuild` /
 * `expo run:*`) with access to `process.env`, so secrets live only in `.env`
 * (which is git-ignored) — NOT in a tracked JSON file.
 *
 * Keys consumed here:
 *   - GOOGLE_MAPS_IOS_API_KEY      (native iOS key, only required if you use
 *                                   PROVIDER_GOOGLE on iOS)
 *   - GOOGLE_MAPS_ANDROID_API_KEY  (native Android key, REQUIRED for Google
 *                                   Maps on Android)
 *   - EXPO_PUBLIC_GOOGLE_MAPS_API_KEY is consumed at runtime from JS for the
 *                                   Places + Geocoding HTTP APIs.
 */

module.exports = () => {
  const iosKey = process.env.GOOGLE_MAPS_IOS_API_KEY ?? '';
  const androidKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY ?? '';
  const googleIosClientId = (process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '').trim();
  const googleIosUrlScheme = googleIosClientId.endsWith('.apps.googleusercontent.com')
    ? `com.googleusercontent.apps.${googleIosClientId.replace(
        '.apps.googleusercontent.com',
        '',
      )}`
    : '';

  return {
    expo: {
      owner: 'immi911',
      name: 'DropYou',
      slug: 'dropyou',
      scheme: googleIosUrlScheme ? ['dropyou', googleIosUrlScheme] : 'dropyou',
      version: '1.1.7',
      orientation: 'portrait',
      icon: './assets/images/D-app-logo.png',
      userInterfaceStyle: 'automatic',
      splash: {
        image: './assets/images/D-app-logo.png',
        resizeMode: 'contain',
        backgroundColor: '#ffffff',
      },
      ios: {
        supportsTablet: true,
        bundleIdentifier: 'co.uk.dropyou.app',
        // Keep SDK 58 updates separate from older binaries using the same public version.
        // Bump this value whenever native iOS dependencies or configuration change.
        runtimeVersion: '1.1.7-sdk58',
        usesAppleSignIn: true,
        infoPlist: {
          NSLocationWhenInUseUsageDescription:
            'DropYou needs your location to find nearby pickups and plan deliveries.',
          NSLocationAlwaysAndWhenInUseUsageDescription:
            'DropYou needs your location to find nearby pickups and plan deliveries.',
          NSCameraUsageDescription:
            'DropYou may use the camera so you can add delivery item photos or scan card details during secure checkout.',
          NSPhotoLibraryUsageDescription:
            'DropYou lets you choose a photo from your library, for example to update the profile picture shown on your account.',
          // Declares the app uses only standard/exempt encryption (skips yearly
          // export-compliance wizard when submitting to App Store Connect).
          ITSAppUsesNonExemptEncryption: false,
        },
      },
      android: {
        package: 'com.dropyou.app',
        adaptiveIcon: {
          foregroundImage: './assets/images/D-app-logo.png',
          backgroundColor: '#ffffff',
        },
        predictiveBackGestureEnabled: false,
        permissions: ['ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION'],
      },
      web: {
        favicon: './assets/favicon.png',
      },
      plugins: [
        // Stripe uses Swift Package Manager and requires dynamic frameworks on iOS.
        ['expo-build-properties', { ios: { useFrameworks: 'dynamic' } }],
        [
          'react-native-maps',
          {
            iosGoogleMapsApiKey: iosKey || undefined,
            androidGoogleMapsApiKey: androidKey || undefined,
          },
        ],
        'expo-apple-authentication',
        'expo-web-browser',
        'expo-secure-store',
        'expo-dev-client',
        'expo-font',
        [
          'expo-location',
          {
            locationAlwaysAndWhenInUsePermission:
              'DropYou needs your location to find nearby pickups and plan deliveries.',
          },
        ],
        '@react-native-community/datetimepicker',
        [
          '@stripe/stripe-react-native',
          {
            /** Apple Pay — add your Stripe merchant id when you enable Apple Pay. */
            merchantIdentifier: '',
            enableGooglePay: false,
          },
        ],
      ],
      extra: {
        eas: {
          projectId: 'f8fabd19-7d45-40cf-9162-ebfa7131500c',
        },
      },
      updates: {
        url: 'https://u.expo.dev/f8fabd19-7d45-40cf-9162-ebfa7131500c',
      },
      runtimeVersion: {
        policy: 'fingerprint',
      },
    },
  };
};
