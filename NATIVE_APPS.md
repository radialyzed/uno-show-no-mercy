# Native app setup

This repository keeps the React + Vite web client as the shared UI for the web, Android, and Windows builds.

## Targets

- Web: existing Vite build and Firebase Hosting deployment.
- Android: Capacitor 8, producing an Android project that can be built as an APK.
- Windows: Tauri 2, configured for an NSIS `.exe` installer.

Firebase Realtime Database remains the multiplayer backend. Players on web, Android, and Windows use the same room data and game engine.

## Prerequisites

- Node.js 22 or newer for Capacitor 8.
- Android: Android Studio 2025.2.1 or newer and an Android SDK installation.
- Windows desktop: Rust toolchain, Microsoft C++ Build Tools (MSVC), and WebView2 runtime/tooling as required by Tauri.

## Android (from `uno-web/`)

```bash
npm install
npm run android:add
npm run android:sync
npm run android:open
```

Use Android Studio to select a device or emulator and build/run the app. For a distributable APK, use Android Studio's Build > Build Bundle(s) / APK(s) menu. The generated `android/` directory is platform output and should be committed after it has been created and reviewed.

## Windows (from `uno-web/`)

```bash
npm install
npm run tauri:dev
npm run tauri:build
```

The Tauri configuration targets an NSIS setup executable. On Windows, the installer is produced under `src-tauri/target/release/bundle/nsis/`.

## Web remains unchanged

```bash
npm run dev
npm run build
```

Firebase Hosting continues to serve `uno-web/dist`.

## Important follow-up before release

1. Test microphone and camera permissions, Agora voice/video, audio playback, clipboard, saved sessions, room deep links, and reconnect behavior on physical Android and Windows devices.
2. Add and review Android permissions for microphone/camera only if the app's voice/video features need them.
3. Move Agora token signing to a trusted server. The current browser source contains an Agora App Certificate and generates RTC tokens on the client. Treat that certificate as exposed: rotate it in the Agora project settings and do not ship a replacement certificate in web or native client code.
4. Add app icons, package metadata, release signing, and privacy/support details before distributing builds.
