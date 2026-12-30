# Requirements

Before you install `expo-apple-sign-in`, check your Expo SDK version and the Apple identifiers for each platform you ship. A missing identifier often shows up only when someone tries to sign in.

## Expo, React and React Native

The Swift and Kotlin modules use Expo Modules 2.0, so SDK 58 is the minimum. If you're trying SDK 59, the [compatibility guide](/getting-started/compatibility) covers the beta and its iOS build requirements.

Run `npx expo install --check` in your app to check React and React Native against your SDK. The versions below belong to the [SDK 58 example](https://github.com/smartsquad/expo-apple-sign-in/blob/develop/example/package.json). An SDK 59 app uses React Native 0.89 and React Native Web 0.22.

| Package | Version in `example/package.json` |
| --- | --- |
| `expo` | `~58.1.5` |
| `expo-modules-core` | `~58.2.4` |
| `react` and `react-dom` | `19.3.0` |
| `react-native` | `0.88.2` |
| `react-native-web` | `~0.21.4` |

## Development build

iOS and Android need a development build that includes the library's native module, `ExpoAppleSignIn`. Expo Go only ships the native modules that are compiled into the Expo Go app, so it cannot load this one. Build with `npx expo run:ios`, `npx expo run:android` or EAS Build, as described in [Installation](/getting-started/installation). Web needs no native module and runs in a browser.

## Platform minimums

| Platform | Minimum | Where it comes from |
| --- | --- | --- |
| iOS | iOS 16.4 | Both `Package.swift` and `ios/ExpoAppleSignIn.podspec` set this deployment target. |
| Android | Set by your Expo project | `android/build.gradle` applies `expo-module-gradle-plugin`, so the module uses the app's SDK levels. |
| Web | A browser page with a `document` | In popup mode, the library adds Apple's JavaScript SDK to the page with a `<script>` tag when sign-in starts. Redirect mode (`webMode: 'redirect'` or `'auto'`) needs `sessionStorage` and a server route that accepts POST at `redirectUri`. |

## Apple account and identifiers

You need a membership in the Apple Developer Program to enable Sign in with Apple on an App ID and to create Services IDs and keys. Each platform then needs its own identifier:

| Platform | Identifier | Passed to the library as |
| --- | --- | --- |
| iOS | The App ID that matches your bundle identifier, with Sign in with Apple enabled. | Nothing. iOS reads it from the signed app. |
| Android | A Services ID with a domain and an HTTPS Return URL. | `clientId` (the Services ID) and `redirectUri` in `AppleAuth.configure`. |
| Web | The same Services ID, with a Return URL on the same origin as your web app. In redirect mode, the Return URL is a server route that accepts POST. | `clientId` and `redirectUri` in `AppleAuth.configure`. |

Apple does not accept `localhost` or IP addresses as Services ID domains or Return URLs, so testing Android or web needs an HTTPS host that you can register. [Apple Developer](/setup/apple-developer) walks through creating the App ID setting, the Services ID and, if your server needs one, the Sign in with Apple key.
