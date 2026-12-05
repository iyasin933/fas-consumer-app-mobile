# Build Guide

Simple commands for local development and EAS Cloud builds.

## 1. Install dependencies

```bash
npm install
```

## 2. Local development

Start Metro:

```bash
npm run start
```

Then press:

- `i` to open iOS Simulator
- `a` to open Android
- `r` to reload
- `j` to open debugger

## 3. Development build with EAS Cloud

Use this when native packages changed, or when you need a real development client.

### Android dev client APK

Use this when you want to run the app on a physical Android device with Metro
attached for live JS and TypeScript changes:

```bash
npx eas-cli@latest build -p android --profile development-device --clear-cache
npx expo start --dev-client -c
```

Install the generated APK on your device, then open it and connect it to the
local Metro bundler.

This build is for development only. It is not the best choice for sharing with
testers because it still expects Metro to be running.
146594

### Android standalone APK for team testing

Use this when you want to share a working APK with your team that launches on
its own, without Metro:

```bash
npx eas-cli@latest build -p android --profile preview
```

This is the correct APK for internal testing and direct installation on team
devices.

## Production

npx eas-cli@latest login
npx eas-cli@latest build -p ios --profile production
npx eas-cli@latest submit -p ios --profile production --latest

For App Store/TestFlight submit after build:
npx eas-cli@latest submit -p ios --profile production

### iOS Simulator

```bash
npx eas-cli@latest build -p ios --profile development --clear-cache
npx eas-cli@latest build:run -p ios --profile development --latest
npx expo start --dev-client -c
```

### Physical iPhone

```bash
npx eas-cli@latest build -p ios --profile development-device --clear-cache
npx expo start --dev-client -c
```

Install the generated build on your registered iPhone, then open the app and connect it to Metro.

## 4. Preview build

Use preview builds for internal testing.

```bash
npx eas-cli@latest build -p ios --profile preview
```

## 5. Production build

Use Node.js 22.13 or newer on the Node 22 LTS line for Expo SDK 58.
The production iOS profile uses Xcode 27.2 to build with the iOS 27 SDK.

Run checks first:

```bash
npm run typecheck
npm run lint
npx expo-doctor
```

Create the production App Store build:

```bash
npx eas-cli@latest build -p ios --profile production
```

Submit the latest production build to App Store Connect:

```bash
npx eas-cli@latest submit -p ios --profile production --latest
```

If App Store Connect rejects the upload because the build number was already
used, bump EAS' remote iOS build number, rebuild, then submit the new build:

```bash
npx eas-cli@latest build:version:set -p ios
npx eas-cli@latest build -p ios --profile production
npx eas-cli@latest submit -p ios --profile production --latest
```

Use a build number higher than the rejected one. For example, if build `8` was
already used for version `1.0.0`, choose `9` when the command prompts for the
new iOS build number.

## 6. Important notes

- This project uses EAS Cloud through `eas.json`.
- `development` is for iOS Simulator development builds.
- `development-device` is for physical iPhone development builds.
- `preview` is for internal testing.
- `production` is for App Store builds.
- If you change native dependencies, rebuild the development client.
- If you only change JavaScript or TypeScript, usually just restart Metro with:

```bash
npx expo start --dev-client -c
```

- Production builds do not update your development client.
- `production.autoIncrement` is enabled in `eas.json`, so each production build gets a new iOS build number.
- `eas submit` uploads an existing build; it does not change that build's number.
