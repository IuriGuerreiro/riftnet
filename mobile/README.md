# Riftnet mobile

React Native app for Android, built with Expo development builds. Expo Go does not work because the app uses native modules.

**Status:** app shell only. Every screen shows sample data from `src/sample/`. Nothing talks to the API yet.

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

## Layout

| Folder | Contents |
| --- | --- |
| `src/navigation/` | Root stack: main view, chat, friends and settings |
| `src/shell/` | The main view: server rail, messages, channels and user card |
| `src/screens/` | One file per screen |
| `src/components/` | Shared pieces such as avatars, buttons and banners |
| `src/sample/` | Placeholder data. Delete each part as its real feature lands |
| `src/theme.ts` | Colors and fonts, same values as the desktop client |

`android/` is generated from `app.json` and not committed.
