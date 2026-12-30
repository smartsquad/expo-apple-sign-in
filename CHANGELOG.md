# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/) and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.2.2] - 2026-12-30

### Added

- Added Swift Package Manager support for Expo SDK 59 and kept CocoaPods support for existing apps.
- Tested the installed package on the SDK 59 beta and added checks for SDK 60 builds as they appear on npm.

### Changed

- Extended the Expo peer range to include previews of 59.0.0 and 60.0.0 and explained which builds npm can install.
- Kept SDK 59 checks running when a test registry listed only incompatible SDK 60 previews.
- Closed the Android sign-in screen when its caller canceled the request, including when the activity was still starting.
- Updated the SDK 58 example and documented both Apple private relay email domains.
- Patched dependencies used by the docs and test tools and added an audit of both lockfiles to CI.
- Restored clean installs with npm 10 on Node 22.

## [1.2.1] - 2026-12-22

### Added

- Added release checks for the installed npm package, native modules, sign-in invariants, mutation coverage and bundle size.

### Changed

- Moved the iOS release checks to GitHub’s Intel Mac runners after the Apple silicon queue timed out.
- Cleared the example’s local credential when Apple revoked access on iOS.
- Compiled JSX in the default JavaScript entry point so bundlers can read it without a custom loader.
- Updated the SDK 58 and Android dependencies, switched popup sign-in to Apple’s CDN, and tested the provider guides and browser callbacks.
- Kept the original cause of unreadable popup failures and made the error guards tolerate inaccessible bridge objects.
- Handled large nonce requests and recognized Apple’s numeric status for unsupported devices.
- Reduced sign-in overhead, isolated configuration changes, and fixed overlapping requests and web redirect replay.

## [1.2.0] - 2026-10-16

### Added

- Demo section in the README and the docs for the example app.
- Sign-in recordings for iOS, Android, and web.
- Added `webMode` (`'redirect'`, `'auto'`) for full-page web sign-in, `AppleAuth.hasWebRedirectResult()`, and the `expo-apple-sign-in/server` handler for Apple's POST.
- Added `web:export` and `web:serve` to the example to test web sign-in through a tunnel.
- Added a local testing guide for web, Android, and iPhone, and pointed the agent skill to it.
- Added a skills.sh badge and an agent skill section to the README.
- Added a release workflow that publishes tagged versions to npm through trusted publishing, with provenance.

### Changed

- Moved the library and the example app to the stable Expo SDK 58 (`expo@~58.0.12`, React Native 0.88.0).
- `AppleAuth.addRevokeListener` stays a no-op on Android. The native module exposes `addListener` but declares no events, so subscribing threw before the first render.
- Noted on the comparison page that 1.1.0 is published on npm.
- Pointed the docs and README to react-native-nitro-google-signin for Google Sign-In and to Invertase for apps not on Expo SDK 58.
- Serve the documentation at https://exsi.smartsquad.io/.
- Web popup sign-in sent the configured `redirectUri` to Apple unchanged instead of the current page URL.
- Renamed the TypeScript source files and `internal/module-scripts` to kebab case, following Expo's file naming.
- Rewrote the agent skill with Agent Skills frontmatter and full coverage of setup, adapters, web redirect, errors, and server verification.
- The npm package leaves out local Android build output (`android/build`).

## [1.1.0] - 2026-10-10

### Added

- `AppleAuth.addRevokeListener` subscribes to Apple's credential revoked notification on iOS and returns a no-op subscription elsewhere.
- `credential.user` carries `middleName`, `namePrefix`, `nameSuffix`, and `nickname`, filled on iOS.
- `TUseAppleAuthResult` names the object returned by `useAppleAuth`.
- `AppleButton` accepts the remaining `Pressable` props, `accessibilityHint`, and reports `accessibilityState`.
- Security policy, support guide, code of conduct, issue forms, and a pull request template.
- End-to-end tests with `e2e` for the example web app and the docs site (`npm run test:e2e`).

### Changed

- `AppleAuth.getCredentialState` returns `unknown` on Android and web instead of guessing from the in-memory credential.
- `AppleAuth.isAvailable` returns `true` on iOS, where the podspec already requires iOS 16.4.
- A second `signIn` call while one is pending fails with `ERR_REQUEST_FAILED` on iOS and Android.
- On web, a closed popup maps to `ERR_REQUEST_CANCELED`, a blocked popup to `ERR_REQUEST_FAILED`, and other Apple JS errors keep their code in the message and the original object as `cause`. A failed script load no longer blocks later attempts.
- `useAppleAuth` tracks `scopes` by value, keeps `isConfigured` current across `AppleAuth.configure` calls, passes options to `signIn`, and clears the credential when Apple revokes it.
- The example app shows a message when Apple revokes the credential and carries test ids.
- iOS maps every `ASAuthorizationError` code the installed SDK defines, including `matchedExcludedCredential`, the credential import and export codes, `preferSignInWithApple`, and `deviceNotConfiguredForPasskeyCreation`, and keeps `ERR_REQUEST_UNKNOWN` for codes added by future SDKs.
- Android matches the redirect URI exactly, passes form fields as JSON, handles the back gesture through `OnBackPressedDispatcher`, keeps the WebView across configuration changes, and cancels a pending request when the activity is destroyed.
- The config plugin is TypeScript in `plugin/src`, wrapped with `createRunOncePlugin`, sets `CFBundleAllowMixedLocalizations` so the Apple sheet follows the device language, and no longer sets `ios.usesAppleSignIn`, so `expo prebuild` stops asking to install `expo-apple-authentication`.
- The module build script fails when `tsc` cannot start instead of exiting with status 0.
- The validation workflow runs ESLint with zero warnings allowed, `npm run lint` joins the documented checks, and the Pages workflow skips deployment with a warning while GitHub Pages is disabled.
- `AppleAuth.request` returns the wrapped error as `cause` on its error response, and the `AppleAuthError` thrown by `AppleAuth.signIn` carries the same `cause`.
- Android errors extend the Expo Modules 2.0 `JavaScriptThrowable`, so the rejection carries the `ERR_*` code itself instead of a `CODE: message` prefix that JavaScript had to parse.
- The example app shows the identity token length instead of its first characters.

## [1.0.2] - 2026-10-10

### Changed

- `package.json` overrides the optional React peers of `@docsearch/react` with the root React versions, so `npm ci` installs from the lock file with both npm 10 and npm 11.

## [1.0.1] - 2026-10-09

### Added

- Documentation site built with VitePress in `docs/`, with the introduction and getting started pages.
- GitHub Pages workflow that publishes the documentation from `main`.
- Setup guides for the Apple Developer portal, iOS, Android, web, and the Expo config.
- Usage, button, hook, error, and backend verification guides, with an `AppleButton` playground.
- Supabase, Clerk, and Firebase guides.
- Example app screenshots for iOS, Android, and web.
- Migration guides from `expo-apple-authentication` and `@invertase/react-native-apple-authentication`.
- Comparison with `expo-apple-authentication`, `@invertase/react-native-apple-authentication`, and `react-apple-signin-auth`.
- API, native module, and troubleshooting reference.
- Agent skill page.

### Changed

- The validation workflow also builds the package and the documentation, and `CONVENTIONS.md`, `AGENTS.md`, and `CONTRIBUTING.md` describe the docs commands.
- `AppleAuth.configure` skips `undefined` values, so options left out of `useAppleAuth` no longer clear a client ID or redirect URI set earlier.
- `signInWithClerk` completes Clerk's transfer step, so an Apple ID that already has a Clerk user gets a session.
- The web `redirectUri` origin error explains the fix without naming specific domains.
- On iOS and Android, `generateNonce` reads its random bytes from Expo's native `uuidv4` function when `crypto.getRandomValues` is missing, and it throws instead of falling back to `Math.random`.
- The example app's Metro config also searches `node_modules/react-native/node_modules`, so iOS and Android builds resolve `@react-native/virtualized-lists`.
- The example app centers the Sign in with Apple button.
- The Android library ships consumer R8 rules that keep `ExpoAppleSignInModule` and the Modules 2.0 runtime classes, so release builds with minification load the native module instead of reporting Sign in with Apple as unavailable.
- The README is a short overview that points to the documentation site.

## [1.0.0] - 2026-10-07

### Added

- Expo module scaffold for Expo SDK 58 and Expo Modules 2.0.
- `generateNonce` and `sha256Hex` nonce helpers.
- `AppleAuthError` with stable codes such as `ERR_REQUEST_CANCELED`, plus `isCancelledError`, `normalizeAppleError`, and the `isSuccessResponse`, `isErrorResponse`, and `isCancelledResponse` guards.
- Identity token decoding that fills the user id and email from the token claims when Apple leaves them out.
- iOS native module on AuthenticationServices, written with `@ExpoModule` and `@JS`.
- JavaScript binding for the `ExpoAppleSignIn` native module.
- Web sign-in through Apple JS in popup mode.
- `AppleAuth` with `configure`, `signIn`, `request`, `isAvailable`, `getCredentialState`, and `signOut`. `signIn` hashes the nonce with SHA-256 for Apple and returns the raw nonce on the credential.
- `useAppleAuth` hook that exposes `signIn`, `signOut`, `credential`, `isLoading`, `error`, and `isAvailable`.
- `AppleButton` with the `black`, `white`, and `whiteOutline` styles and the `signIn`, `continue`, and `signUp` labels, plus `AppleLogo` for the Apple mark.
- Android sign-in through the Services ID web flow in its own activity, written with `@ExpoModule` and `@JS`.
- `signInWithSupabase` adapter, exported from `expo-apple-sign-in/supabase`.
- `signInWithClerk` adapter using the `oauth_token_apple` strategy, exported from `expo-apple-sign-in/clerk`.
- `signInWithFirebase` and `toFirebaseAppleCredential`, exported from `expo-apple-sign-in/firebase`.
- Config plugin that sets `ios.usesAppleSignIn` and adds the Sign in with Apple entitlement.
- Example app for iOS, Android, and web.
- `CONVENTIONS.md`, `AGENTS.md`, and `CONTRIBUTING.md`.
- GitHub Actions validation on `main` and on pull requests into `main`.
- README with install, setup, and usage.
- Agent skill in `skills/expo-apple-sign-in`.
- `expo-apple-sign-in/app.plugin.js` export path.

### Changed

- The native binding reads the Expo SDK 58 module host first and falls back to `requireOptionalNativeModule`.
- A missing native module now raises an error that says to rebuild the development client.
- On web, `redirectUri` must share the origin of the page, which catches apex and subdomain mismatches after Apple's popup returns.
- The example app is a single screen with `AppleButton`, and its README explains that Expo Go is not supported.
- iOS errors use the SDK 58 `Exception(name:description:code:)` initializer, so `ERR_REQUEST_CANCELED` and the other codes reach JavaScript.
- The Android sign-in screen sits below the status bar and the display cutout on edge-to-edge devices.
- Android registers through the Modules 2.0 generated module list, and `expo-module.config.json` no longer lists `android.modules`.
- The config plugin loads `@expo/config-plugins` from the Expo process that requires it, so `file:` and sibling installs work.
- The npm package ships `src` without tests, because the `react-native` and `browser` export conditions point at it.

[Unreleased]: https://github.com/smartsquad/expo-apple-sign-in/compare/v1.2.2...HEAD
[1.2.2]: https://github.com/smartsquad/expo-apple-sign-in/compare/v1.2.1...v1.2.2
[1.2.1]: https://github.com/smartsquad/expo-apple-sign-in/compare/v1.2.0...v1.2.1
[1.2.0]: https://github.com/smartsquad/expo-apple-sign-in/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/smartsquad/expo-apple-sign-in/compare/v1.0.2...v1.1.0
[1.0.2]: https://github.com/smartsquad/expo-apple-sign-in/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/smartsquad/expo-apple-sign-in/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/smartsquad/expo-apple-sign-in/releases/tag/v1.0.0
