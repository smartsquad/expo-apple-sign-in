<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/public/logo-dark.svg">
    <img src="docs/public/logo-light.svg" alt="Expo Apple Sign In" width="120">
  </picture>
</p>

<h1 align="center">expo-apple-sign-in</h1>

<p align="center">
  <strong>Sign in with Apple for Expo.</strong><br />
  One API and one Apple-style button for iOS, Android and web, with adapters for Supabase, Clerk and Firebase
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/expo-apple-sign-in"><img src="https://img.shields.io/npm/v/expo-apple-sign-in?style=flat-square" alt="npm version" /></a>
  <a href="https://skills.sh/smartsquad/expo-apple-sign-in"><img src="https://skills.sh/b/smartsquad/expo-apple-sign-in" alt="skills.sh" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green?style=flat-square" alt="License: MIT" /></a>
  <a href="https://exsi.smartsquad.io/getting-started/compatibility.html"><img src="https://img.shields.io/badge/Expo%20SDK-58%20%7C%2059%20beta-000020?style=flat-square&logo=expo&logoColor=white" alt="Expo SDK 58 and SDK 59 beta" /></a>
  <img src="https://img.shields.io/badge/platforms-iOS%20%7C%20Android%20%7C%20Web-4630EB?style=flat-square" alt="Platforms: iOS, Android, Web" />
</p>

<p align="center">
  <a href="https://exsi.smartsquad.io/">Documentation</a> ·
  <a href="https://exsi.smartsquad.io/getting-started/quick-start.html">Quick start</a> ·
  <a href="#demo">Demo</a> ·
  <a href="https://exsi.smartsquad.io/providers/supabase.html">Providers</a> ·
  <a href="https://exsi.smartsquad.io/comparison.html">Comparison</a> ·
  <a href="https://github.com/smartsquad/expo-apple-sign-in/blob/main/CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <img src="docs/public/og.png" alt="Sign in with Apple for Expo on iOS, Android and web." width="800" />
</p>

---

> [!IMPORTANT]
> **Use a development build on iOS and Android.** Expo Go doesn't include this native module. The example runs on SDK 58. New iOS projects on the [SDK 59 beta](https://expo.dev/changelog/sdk-59-beta) use Swift Package Manager, which needs `expo-apple-sign-in` 1.2.2 or later. [Existing CocoaPods projects](https://exsi.smartsquad.io/getting-started/compatibility.html#swift-package-manager-and-cocoapods) can keep their setup.

## Install

```bash
npx expo install expo-apple-sign-in
```

Add the config plugin to `app.json`, then build a development client. The plugin enables the Sign in with Apple entitlement for iOS and sets `CFBundleAllowMixedLocalizations` to `true` unless your app already defines it, so the Apple sheet follows the device language.

```json
{
  "expo": {
    "plugins": ["expo-apple-sign-in"]
  }
}
```

```bash
npx expo prebuild
npx expo run:ios
```

Use `npx expo run:android` for the Android build. On web, the [setup guide](https://exsi.smartsquad.io/setup/web.html) covers the Return URL and the server route you need for a full-page redirect.

## Quick start

On iOS, enable Sign in with Apple for your app's App ID. You can skip `AppleAuth.configure` in an iOS-only app. Android and web open Apple's web flow, which needs a Services ID and an HTTPS Return URL registered in the Apple Developer portal. Pass both to `AppleAuth.configure` once. On web, the Return URL must share the page's scheme, host and port. The button below uses a popup in the browser.

```tsx
import { useState, type ReactElement } from 'react'
import { Text, View } from 'react-native'
import { AppleAuth, AppleButton } from 'expo-apple-sign-in'

AppleAuth.configure({
  clientId: 'com.example.app.web',
  redirectUri: 'https://app.example.com/auth/callback',
})

export default function App(): ReactElement {
  const [status, setStatus] = useState('Signed out')

  return (
    <View style={{ flex: 1, justifyContent: 'center', gap: 16, padding: 24 }}>
      <AppleButton
        buttonStyle="black"
        buttonType="signIn"
        onSuccess={(credential) => setStatus(`Apple user ${credential.user.id ?? 'unknown'}`)}
        onCancel={() => setStatus('Canceled')}
        onError={(error) => setStatus(`Sign-in failed: ${error.code}`)}
      />
      <Text>{status}</Text>
    </View>
  )
}
```

`AppleAuth.signIn()`, which the button calls, returns the same credential on every platform. It hashes the nonce with SHA-256 before sending it to Apple and puts the raw nonce on `credential.nonce`, which is the value Supabase and Firebase check against the identity token. Do not hash it again.

The example above shows the Apple user ID. Your app still needs a session. If you use [Supabase](https://exsi.smartsquad.io/providers/supabase.html), [Clerk](https://exsi.smartsquad.io/providers/clerk.html) or [Firebase](https://exsi.smartsquad.io/providers/firebase.html), run the adapter from the button's `onPress`. It asks Apple for the credential itself. Calling it from `onSuccess` would open the sheet twice.

If you run your own backend, use `onSuccess` to [send the credential for verification](https://exsi.smartsquad.io/guides/backend.html). Save the person's name when Apple first supplies it. Later sign-ins can still include an email address, but the token never carries the name.

## Demo

The [`example`](example/) folder is a single-screen Expo SDK 58 app that installs this package from the parent folder (`file:..`) and shows `AppleButton`. iOS and Android need a development build. Expo Go cannot load the native module.

Start in the repository root and install both sets of dependencies.

```bash
npm install
cd example
npm install
npx expo run:ios
```

`npx expo run:ios` compiles the development client and opens it on a simulator or device. For Android, run the following command in `example/`.

```bash
npx expo run:android
```

You can try the interface in a browser without a native build. In `example/`, start the development server on port `43180`.

```bash
npm run web
```

The example uses `webMode: 'auto'`. Desktop browsers normally open a popup. Mobile browsers redirect the tab, so they need a route that accepts Apple's POST. For both modes, run `npm run build` at the repository root, then `npm run web:serve` in `example/`. The [local testing guide](https://exsi.smartsquad.io/guides/local-testing.html) explains how to set the environment variables and register the HTTPS tunnel with Apple.

Android and web read `EXPO_PUBLIC_APPLE_SERVICE_ID` and `EXPO_PUBLIC_APPLE_REDIRECT_URI`, either exported in the shell or written in `example/.env`. iOS signs in with the app's App ID. Set `ios.bundleIdentifier` in `example/app.json` to an App ID that has Sign in with Apple enabled, then rebuild. The same steps are on the [demo page](https://exsi.smartsquad.io/examples.html).

<p align="center">
  <img src="docs/public/screenshots/sign-in-ios.gif" alt="Sign in with Apple on an iPhone: the example, Apple's sheet, then a signed-in screen with the email hidden" width="220" />
  <img src="docs/public/screenshots/sign-in-android.gif" alt="Sign in with Apple on an Android phone: the example, Apple's page, the confirm step, then a signed-in screen with the email hidden" width="220" />
  <img src="docs/public/screenshots/sign-in-web.gif" alt="Sign in with Apple in a phone browser: the example, Apple's page, the confirm step, then a signed-in screen with the email hidden" width="220" />
</p>

The web recording shows Brave on Android with the redirect mode.

## Providers

Call the adapter from `onPress`. Each one asks Apple for a credential and sends it to the provider. You can import it from `expo-apple-sign-in` or the provider entry below.

| Provider | Call | What to check |
| --- | --- | --- |
| [Supabase](https://exsi.smartsquad.io/providers/supabase.html) (`expo-apple-sign-in/supabase`) | `signInWithSupabase(supabase)` | Check `data.error` before saving the first name and last name to the profile. |
| [Clerk](https://exsi.smartsquad.io/providers/clerk.html) (`expo-apple-sign-in/clerk`) | `signInWithClerk({ signIn, signUp, setActive })` | Wait for both legacy hooks to load before mounting the button. The adapter handles returning users and reports `createdSessionId`. |
| [Firebase](https://exsi.smartsquad.io/providers/firebase.html) (`expo-apple-sign-in/firebase`) | `signInWithFirebase(signInWithCredential)` | Your callback receives the identity token and raw nonce. Use them to build the Apple credential for your Firebase SDK. |

## Why this package

On iOS, Apple presents a native sheet. On Android and web, the same person signs in through Apple's web flow with a Services ID. In both cases your backend receives the same credential shape, so it can use one handler for all three platforms. The [comparison](https://exsi.smartsquad.io/comparison.html) covers the tradeoffs and bundle sizes.

For Sign in with Apple on earlier Expo SDKs, see [@invertase/react-native-apple-authentication](https://github.com/invertase/react-native-apple-authentication). If your app also offers Google Sign-In, [react-native-nitro-google-signin](https://react-native-nitro-google-sign-in.github.io/) covers Android Credential Manager and iOS.

## Agent skill

The [agent skill](skills/expo-apple-sign-in/SKILL.md) covers the library API, the nonce rule, Apple Developer setup and the three provider adapters. You can install it from the repository with the `skills` CLI.

```bash
npx skills add smartsquad/expo-apple-sign-in
```

Add `-g` for a user-level install, or `-a claude-code` (or another agent) to target one agent. The [agent skill page](https://exsi.smartsquad.io/agents/skill.html) lists what the skill covers.

## Documentation

The [documentation site](https://exsi.smartsquad.io/) covers [requirements](https://exsi.smartsquad.io/getting-started/requirements.html), the [Apple Developer setup](https://exsi.smartsquad.io/setup/apple-developer.html) for each platform, [usage](https://exsi.smartsquad.io/guides/usage.html), [backend verification](https://exsi.smartsquad.io/guides/backend.html), the [API reference](https://exsi.smartsquad.io/reference/api.html) and [troubleshooting](https://exsi.smartsquad.io/reference/troubleshooting.html). The [demo](#demo) runs the same sign-in screen from [`example/`](example/).

## Contributing

[Contributing](CONTRIBUTING.md) explains how to set up the library and the example. From the repository root, you can check a change and try the package a user would install.

```bash
npm test -- --runInBand --coverage
npm run typecheck
npm run lint -- --max-warnings 0
npm run build
npm run test:package
npm run docs:build
```

To try sign-in without an Apple account, follow the [local testing guide](https://exsi.smartsquad.io/guides/local-testing.html). The [verification notes](VERIFICATION.md) connect past fixes to tests and explain what the benchmarks and proofs cover.

For questions, read [SUPPORT.md](SUPPORT.md). Report a vulnerability by email as [SECURITY.md](SECURITY.md) describes, never in a public issue. Everyone who takes part in the project follows the [code of conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE), copyright Smart Squad Srl.
