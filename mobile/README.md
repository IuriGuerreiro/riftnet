# Riftnet mobile

React Native app for Android, built with Expo development builds. Expo Go does not work because the app uses native modules.

**Status:** the app shell, email login and [push notifications](../docs/features/notifications.md#android-push) work. Messages, servers and calls still show sample data from `src/sample/`. Google login is not on the phone yet: the API only redirects to the web app or a desktop loopback address.

## Set up

1. Install Android Studio with SDK 36, NDK 27.1 and JDK 17.
2. Set `ANDROID_HOME` to your SDK folder.
3. Plug in a phone with USB debugging on, or start an emulator. `adb devices` should list it.
4. Run `pnpm install` from the repository root.

## Run

```sh
cd mobile
pnpm android
```

This builds the app, installs it and starts live reload. Build again only when native packages or `app.json` change. Otherwise `pnpm start` is enough.

The app uses `https://api.riftnet.app` by default. To use a local API with a debug build:

```sh
adb reverse tcp:7100 tcp:7100
EXPO_PUBLIC_API_HTTP=http://127.0.0.1:7100 pnpm start
```

Release builds only allow HTTPS. CI builds a test APK only on `prod`, and **Release app** publishes the signed one. See [Android APK](../docs/architecture/deployment.md#android-apk).

## Layout

| Folder | Contents |
| --- | --- |
| `src/navigation/` | Root stack: login screens when logged out, the app when logged in |
| `src/api/` | API calls. The session is kept in the Android Keystore through `expo-secure-store` |
| `src/notifications/` | Push registration, the settings it needs, and clearing notifications you already read |
| `src/shell/` | The main view: server rail, messages, channels and user card |
| `src/screens/` | One file per screen |
| `src/components/` | Shared pieces such as avatars, buttons and banners |
| `src/sample/` | Placeholder data. Delete each part as its real feature lands |
| `src/theme.ts` | Colors and fonts, same values as the desktop client |

The session store, token refresh, API types and login rules come from [`libs/client-shared`](../libs/client-shared), which the desktop client uses too.

`android/` is generated from `app.json` and not committed.
