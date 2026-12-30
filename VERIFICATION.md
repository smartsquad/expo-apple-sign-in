# Verification

On an arm64 Mac running Node 22.24.0, the JavaScript side of a successful sign-in with simulated transports ran **1.11 to 1.76 times as fast** as in `v1.2.0`. A stress test with 8,192 repeated scopes was the only case above 100×. These measurements exclude Apple’s sheet, network latency and the time a person takes to respond.

## What changed in size and speed

Run `npm run benchmark` from a checkout with the `v1.2.0` tag. [The benchmark](./internal/benchmark.js) reads that revision with Git and applies the same Expo Babel preset to both versions. It checks which transport ran and what it returned, warms each case, alternates the order, then reports the median of nine samples. Times below are rounded to the nearest nanosecond per call. Ratios use the original samples.

| Operation | v1.2.0 | Updated library | Speedup |
| --- | ---: | ---: | ---: |
| Web popup with the SDK loaded | 3,363 | 3,023 | 1.11× |
| iOS with a supplied nonce and state | 2,301 | 1,875 | 1.23× |
| Android with Web Crypto | 4,448 | 2,998 | 1.48× |
| Android with the Expo UUID fallback simulated by Node | 7,263 | 4,130 | 1.76× |
| Partial configuration with no subscribers | 204 | 9 | 21.96× |
| Generating a 32-byte nonce | 1,145 | 974 | 1.18× |
| Hashing a 64-byte string | 2,353 | 1,938 | 1.21× |
| Generating the web callback page | 2,947 | 2,800 | 1.05× |
| Web with missing settings | 2,331 | 43 | 54.69× |
| iOS with a missing module | 2,300 | 41 | 56.27× |
| Web with 256 grouped scopes | 17,150 | 4,688 | 3.66× |
| Web with 2,048 grouped scopes | 729,558 | 13,974 | 52.21× |
| Web with 8,192 grouped scopes | 11,436,603 | 46,769 | 244.53× |

For the last three rows, the first half of the list contains `name` and the rest contains `email`. Both revisions send `name email`. The old filter searched from the start for every occurrence of `email`. A single pass through a set now preserves the order of first appearance. The two-scope popup row is the useful comparison for ordinary web calls.

The same checks passed on Node 24.24.0. The four successful requests ran 1.17 to 1.82 times as fast as the baseline, and the largest scope list ran 247.64 times as fast.

### What Hermes measured

The [benchmark app](./internal/fixtures/hermes-entry.js) ran on an ARM64 Android API 36 emulator in release mode with R8 enabled. Both versions used the installed native module. Each launch warmed up both versions and alternated their order for nine rounds. The table gives the median of five launch medians in microseconds per call. The app never opened Apple’s sheet during these measurements.

| Operation | Calls per round | v1.2.0 | Installed package |
| --- | ---: | ---: | ---: |
| Partial configuration | 10,000 | 1.87 | 0.61 |
| Generate a nonce | 1,000 | 16.83 | 10.92 |
| Check availability | 1,000 | 1.43 | 1.45 |
| Reject missing Android settings | 500 | 3.26 | 1.66 |

The availability timings overlapped across launches. This run gives no evidence of a faster availability check. A physical device may have different timings.

### Source and bundle size

| Measure | v1.2.0 | Updated library |
| --- | ---: | ---: |
| Runtime source lines | 3,107 | 2,648 |
| Module script lines | 236 | 98 |
| Test source lines | 2,227 | 4,669 |
| All source lines, including checks and benchmarks | 7,084 | 9,548 |
| Minified native library in bytes | 20,539 | 14,363 |
| Minified web library in bytes | 20,539 | 18,855 |
| Android example bundle in bytes | 989,826 | 981,764 |
| iOS example bundle in bytes | 985,183 | 977,092 |
| Web example bundle in bytes | 413,641 | 412,523 |

The runtime lost 459 lines (15%). The module scripts lost 138 lines (58%). The tests and release checks bring the full source count up by 2,464 lines.

Runtime counts include TypeScript, Swift and Kotlin in `src`, `plugin/src`, `ios` and `android/src/main` outside tests. Tests live in `src/__tests__`, `android/src/test` and `tests`. The full count also includes JavaScript, Vue, CSS, shell, SMT-LIB, Gradle and the podspec. Counts include comments and blank lines and exclude generated output, Markdown, manifests and lockfiles.

An early comparison with `v1.2.0` caught an omitted `cause` property on configuration errors. Both versions produced the same JSON because the original value was `undefined`. Comparing the objects directly exposed the difference. The updated response preserves the property.

After the dependency refresh, a separate run generated 4,000 requests per platform with supplied nonces and state. It compared transport arguments, configuration, availability, responses and cached credentials with `v1.2.0`. All 12,000 comparisons matched. The inputs covered native and popup calls, including failures. The redirect changes have their own tests below.

The library figures use esbuild 0.28.2 with minified ES modules, automatic JSX, platform extensions and external peers. Both example exports used the same Expo 58.1.4 app, dependencies and Metro settings. Only the library source changed. The figures count the production JavaScript with bytecode disabled and exclude source maps. Native maps exclude the web SDK and server bridge. The web map excludes the native module lookup.

The [package check](./internal/verify-package.mjs) allows 15,500 bytes for the native entry and 20,000 each for browser and default JavaScript. The compiled default entry measured 18,990 bytes. The [timing check](./internal/benchmark.js) requires at least 75% of the baseline throughput for ordinary operations, 5 times the baseline for early configuration or linking errors and 25 times the baseline for 8,192 grouped scopes. These margins allow for differences between machines.

## Release 1.2.2

The library and example use Expo 58.1.5 and Expo Modules Core 58.2.4. On December 30, 2026, `npm audit` found no advisories in either lockfile. Both projects passed `npm ls --all` and `expo install --check` with npm 11.

The first CI run failed on Node 22. The `glob` and `minimatch` overrides left out the major versions they installed, so npm 10 looked for older versions. Adding the installed versions to the override keys fixed the problem. Clean installs on Node 22 with npm 10.9.9 and Node 24 with npm 11.21.3 produced identical archives. Each contained 145 files and measured 92,622 bytes.

All 200 Jest tests passed in shuffled order on Node 22, 24 and 26. The tests covered all 478 lines, 491 statements, 93 functions and 351 branches in the coverage report. Stryker tried 947 changes to the code. The tests caught 923, 11 timed out and 13 survived, for a mutation score of 98.63%. Z3 found no counterexample in the [ten models](./tests/invariants.smt2).

The [SDK selection tests](./src/__tests__/sdk-compatibility.test.ts) simulate a registry that lists only patch and minor previews for an SDK. For example, npm rejects `60.0.1-canary.1` for the range `^60.0.0-0`. If SDK 60 has only incompatible previews, the check reports the range and keeps SDK 59 in the matrix.

A separate comparison covered 4,160 versions. For each of SDKs 59 and 60, it combined minor versions 0 through 12 with patch versions 0 through 31. Each combination ran as a stable release and with four suffixes, `-0`, `-beta.2`, `-canary-20261226-1a2b3c` and `-preview.1`. The selector and npm’s version matcher agreed on every case.

Fresh apps on Expo 58.1.5 and 59.0.7 installed the archive. Each passed six sign-in tests and six redirect tests in Chromium. The docs passed 12 more browser tests.

Xcode built unsigned simulator apps with CocoaPods on both SDKs and Swift Package Manager on 59.0.7. All three builds linked `AuthenticationServices`, registered the module once and included the Sign in with Apple entitlement. The SDK 59 app used React Native 0.89.1, Expo Modules Core 59.0.6 and `expo-modules-autolinking` 59.0.7. The Swift tests exercised the callbacks without opening Apple’s sheet.

The [provider checks](./internal/fixtures/provider-sessions.mjs) installed the archive and ran Firebase Auth locally. Supabase JS 2.121.0 used a local HTTP stub. The guide tests exercised both Apple relay domains and varied `email_verified` independently of `is_private_email`.

### Android cancellation

Before the fix, canceling the caller released the pending request but left its activity on screen. The [regression test](./android/src/test/java/expo/modules/applesignin/AppleActivityTest.kt) reproduced this on Android API 26, 35 and 37. It now cancels before and after activity creation, starts a second sign-in and verifies that only the old screen closes. All 22 Android tests passed on Expo 58.1.5 and 59.0.7.

## Expo SDK 59 beta

On December 22, 2026, the published 1.2.1 package bundled for all three platforms on Expo 59.0.5. Swift Package Manager then stopped during iOS prebuild because the podspec was the only place the library declared `AuthenticationServices`. This is why the [SDK checks](./CONTRIBUTING.md#test-another-expo-sdk) build an installed archive as well as exporting JavaScript.

With `Package.swift` in the archive, the following checks passed on Expo 59.0.5 and 59.0.6. Each test app used the matching Expo Modules Core version, React Native 0.89.1, React 19.3.0 and React Native Web 0.22.0. On 59.0.6, both iOS builds used `expo-modules-autolinking` 59.0.6 and registered the module once.

| Platform | What passed |
| --- | --- |
| iOS | Xcode 27.3 built unsigned simulator apps with Swift Package Manager and CocoaPods. Both builds included `ExpoAppleSignIn`, its provider entry and the Apple sign-in entitlement. The Swift session tests passed with the SDK 59 exception implementation. |
| Android | All 19 tests passed. The release archives retained the module's members through R8 and registered the class once. |
| Web | Chromium passed six example tests and six production callback tests against the installed archive. |

The December 2 SDK 59 canary also reproduced an npm peer conflict. With the updated Expo range, npm resolved the dependency tree without overriding peer checks. The app typechecked and Metro exported bundles for iOS, Android and web with React Native 0.89.0-rc.4. No SDK 60 package was available to run. No test signed into a live Apple account.

The updated archive also passed the Android release checks and an unsigned arm64 iOS simulator build on Expo 58.1.4. The iOS app linked `AuthenticationServices` and included the module, entitlement and localization setting.

### Android sign-in on Expo 59.0.6

An ARM64 release build with R8 enabled ran on two offline Android API 36 emulators. Without a Services ID, the example found the native module and explained how to configure it. With test settings, the first emulator showed an “App isn't responding” dialog. The main thread was creating the WebView, and the sign-in screen took 8.9 seconds to open. An iOS build was running at the same time.

After the other builds finished, six attempts across three app restarts took 77 to 386 milliseconds to open the screen. On a second fresh emulator, the first launch took 857 milliseconds. All three attempts on that emulator passed. Both Back and Close returned `Canceled` and re-enabled the button. The timeout didn't recur. These checks cover opening and dismissing the screen without contacting Apple.

### Early check with React Native 0.90

[Expo plans to use React Native 0.90 for SDK 60](https://expo.dev/changelog/sdk-59-beta). To check for changes to the React Native API, a separate app paired Expo 59.0.5 with the December 16 [React Native nightly](https://reactnative.dev/releases/overview), `0.90.0-nightly-20261216-40af4d8b1`. Expo recommends 0.89.1 for this SDK.

TypeScript checked the app, the public API and all 23 source files in the archive against the nightly's React Native types. Metro exported the three bundles. Prebuild generated the Android project and the iOS project with Swift Package Manager, including the module registration and Apple entitlement. The check stopped before native compilation. SDK 60 still needs its own builds and tests.

On December 30 the same checks passed with the 1.2.2 archive, Expo 59.0.7 and `react-native@0.90.0-nightly-20261228-487484e8c`. Expo still recommended React Native 0.89.1 for SDK 59.

## What ran with Expo SDK 58

The following measurements describe the 1.2.1 release.

The library and example both use Expo 58.1.4, Expo Modules Core 58.2.3, React 19.3.0 and React Native 0.88.2. Both dependency trees passed `npm ls --all` and `expo install --check`. The React, React DOM, React Native and React Native Web versions follow Expo’s SDK 58 selections. The installed JSX transform requires Babel 7, the React and import lint plugins support ESLint through 9, and the TypeScript parser requires a release below 6.1.

| Check | Observed result |
| --- | --- |
| Jest | All 195 tests in 16 suites passed in shuffled order on Node 22, 24 and 26. |
| Coverage | Jest covered all 478 lines, 491 statements, 93 functions and 351 branches it instrumented under `src/`. The native modules, config plugin and documentation have separate checks. |
| Mutation testing | Stryker changed 16 files one expression at a time. Of 947 changes, 923 failed a test, 11 timed out and 13 survived. The score was 98.63%. |
| TypeScript | The library, plugin, Jest tests, browser tests, example app and [package consumer](./tests/consumer.ts) passed their checks. |
| npm | A clean install and build produced a 91,950-byte archive. All 144 files matched their inputs byte for byte, including 46 staged files and 98 compiler outputs. The consumer installed the archive, loaded both plugin paths, handled a POST and bundled all JavaScript entries. An offline publish dry run accepted the same archive. |
| Providers | A Firebase Auth emulator recognized the same account on its second sign-in. The Supabase client completed two sessions against local responses. Both signed out and handled cancellation. Clerk used simulated replies. |
| Chromium | Six development app cases, six production callback cases and eleven documentation cases passed. The site served all 28 pages, including separate Markdown downloads for the 27 guides. |
| Documentation | The suite parsed 81 TypeScript, TSX and JSON samples across the guides, READMEs and agent skill. It checks syntax and package imports. The provider and backend tests also execute selected examples. |
| Expo config | Expo’s generated configuration listed the plugin once, enabled the Sign in with Apple entitlement and set `CFBundleAllowMixedLocalizations`. |
| Android | All 19 tests passed, including activity checks on API 26, 35 and 37. The release check compared JVM member descriptors after R8 and found one module registration in the Expo archive. |
| iOS | The Swift harness exercised 120 sessions with simulated callbacks. An unsigned simulator build compiled and linked the installed module and registered it with Expo. This Mac had no simulator runtime to launch the app. |

The browser tests submit synthetic forms to a local server. They never open an Apple account or a live provider session. The coverage figures describe the measured code paths. Two inputs can follow the same path and still produce different outcomes.

The mutation run exposed a problem with the tests themselves. With fast-check 5, a failing property can reject a promise even when its predicate is synchronous. Nineteen checks had let Jest finish without waiting for that result. All 39 calls to `fc.assert` now use `await`, and lint rejects a bare call.

Two changes removed the web button styles without failing a test. The [rendering test](./src/__tests__/apple-mark.test.ts) now checks the styles before hydration, and [Chromium](./tests/example.e2e.ts) checks the cursor, text selection and spacing between words on the page.

Stryker counts timeouts as detected changes. Its report in `reports/mutation/mutation.json` lists each surviving edit. The following examples explain why a change can leave the result intact.

| Surviving edits | Why the tests still pass |
| --- | --- |
| Five edits removed checks for missing values. | A failed read reaches a `catch` block that returns the same fallback. |
| Three edits changed empty React dependency lists to lists containing a constant. | The dependencies still have the same values on the next render. |
| Three edits changed the platform check, default popup mode or discard action. | The redirect reader checks the platform again. An empty mode still opens a popup, and an empty action still skips publishing the credential during sign-out. |
| Two edits changed the fallback user agent or the check for a string authorization code. | Both fallback strings select desktop behavior. The credential converter already discards nonstring codes. |

In a disposable copy, the [archive check](./internal/verify-package.mjs) failed each time a file went missing. The three trials removed `build/index.d.ts`, `build/adapters/credential.js` and `plugin/build/index.js` separately. Adding an obsolete helper under `build/` also failed the check. These checks caught uncompiled JSX in the default JavaScript entry during release preparation.

## What the proofs establish

[The SMT-LIB file](./tests/invariants.smt2) asks Z3 for a counterexample to each of ten statements. Each query returned `unsat`. The runner fails on a counterexample, an unknown answer, a missing result or a solver error. The transition proofs cover finite sequences of arbitrary length by proving an initial condition and one step from any state satisfying the invariant. They apply to the models below. Tests check the correspondence with the implementation.

| Model | Statement and assumptions | Implementation check |
| --- | --- | --- |
| Configuration | For each key, the last defined value wins. An omitted value is the identity. Patching is associative and repeating a patch has no further effect on the value. | [Generated patches](./src/__tests__/apple-auth.test.ts) include empty values. Mutating an input array or a returned copy leaves stored scopes unchanged. |
| Web replay | One result in one tab allows at most one replay claim and one delivery. Claiming preserves the result. Delivery and sign-out remove it. | [196 traces](./src/__tests__/redirect.test.ts) combine four outcomes, seven prefixes and seven next actions. Each trace ends with reads and repeat requests. |
| Native ownership | Successful starts minus releases is zero or one. A different request cannot release the owner. Identifiers must be fresh while stale callbacks can still arrive. | Android uses atomic compare-and-set. Swift serializes the check and update on the main actor and compares controller identity. Both suites send late and duplicate callbacks. |
| Android cancellation | If a canceled request opens a WebView, it already has a dismissal handler. The model orders the activity's three checks against removal of the request and cancellation of its deferred result. | The activity checks the request ID, registers a handler and then checks that the result is still active. Closing the screen depends on Android running the main thread's queued work. |
| Hook loading | The pending count equals starts minus completions. A completion requires an outstanding call. The proof assumes counts fit in the exact integer range of JavaScript. | [React tests](./src/__tests__/react.test.tsx) let a second request fail while the first is still running. |
| Random byte allocation | For a nonnegative byte count `b`, the smallest number of UUID draws that supplies `2b` digits is `ceil(2b / 30)`. The two default slices partition 96 hex digits at position 64. | [Nonce tests](./src/__tests__/nonce.test.ts) check the byte representation, UUID fields, failure without a source and digest agreement with Node. The model assumes a functioning source and says nothing about entropy. |
| Web Crypto reads | Each byte of an allocated buffer belongs to exactly one read of 1 to 65,536 bytes when the request exceeds the per-call limit. | [Nonce tests](./src/__tests__/nonce.test.ts) check exact content and call counts just below, at and above the first two boundaries. |
| Built-in button | Between a press and completion, a synchronous flag prevents another start on the same mounted button. Rendering cannot reset the flag. A custom `onPress` owns its own pending state. | [React tests](./src/__tests__/react.test.tsx) send five presses before a render, then resolve, cancel or reject the request. |
| Scope order | After any prefix over `name`, `fullName` and `email`, the canonical order matches the first index of each distinct scope. | [Web tests](./src/__tests__/apple-js.test.ts) use an independent first-index oracle. Android enumerates all 121 valid lists through length four. Swift also includes two unsupported values, for 781 lists. Android applies its documented `name email` default after normalizing an empty list. |
| Clerk activation | A completed sign-up or sign-in can activate only its own session. A failed transfer, a missing session or a restricted sign-up failure cannot activate a previous session. | [Adapter tests](./src/__tests__/adapters.test.ts) cover all 128 combinations of seven flags, including stale session values on the unused branch. |

As a cross-check, a separate run deliberately changed one rule at a time in memory. For instance, it let a stale callback release the current owner and allowed a second press before a render. For each of the original nine changes, Z3 found a counterexample to the altered rule and no counterexample to the other eight. Disabling the Android dismissal handler in the tenth model produced a counterexample only for that check.

Several other contracts follow directly from the data flow. Each request copies the selected scopes and reads the remaining settings before its first suspension. The configuration contains only strings and an array of strings, so those copies share no mutable members with the caller. A later configuration change affects the next request.

The [response guards](./src/__tests__/responses.test.ts) compare one tag with three distinct literals. For any well-formed response exactly one comparison succeeds. The [credential converter](./src/credential.ts) checks for a nonblank token before constructing the result. It uses a profile value first and falls back to decoded claims only for missing ID and email. The [adapters](./src/__tests__/adapters.test.ts) send the original nonce to Firebase and Supabase. Clerk receives the token and activates a session only when its chosen branch returns one.

## Counterexamples and limits

| Assumption | Witness and current behavior |
| --- | --- |
| A copied configuration cannot be mutated from outside. | Pushing a new scope into the original array used to change later requests. Configuration now copies on both write and read. |
| A successful iOS build includes the module. | Starting CocoaPods at the repository root produced an app without the sign-in module. The [validation workflow](./.github/workflows/validate.yml) runs CocoaPods from `example/ios` and checks the pod version, compiled library and generated module list. |
| A resolved popup always contains a credential. | A missing reply, an authorization code alone and a blank token now produce `ERR_MISSING_IDENTITY_TOKEN`. The [popup tests](./src/__tests__/apple-js.test.ts) cover these replies and preloaded scripts from both Apple hosts. |
| A successful SDK script load means the API exists. | A load event with no `AppleID.auth` left subsequent calls waiting. All waiters now receive an error and a new call can load the script again. |
| Any length fits in one Web Crypto call. | A request for 65,537 bytes failed with `QuotaExceededError`. The helper now [splits larger reads](./src/__tests__/nonce.test.ts) and keeps the 32-byte default in one call. |
| An SDK error can always describe itself. | Reading `error`, `message` or the prototype can throw. The [popup tests](./src/__tests__/apple-js.test.ts) check that the resulting error keeps the original cause. |
| Testing an unknown error with `instanceof` always gives a boolean. | A revoked proxy throws on a prototype lookup. The [error guards](./src/__tests__/errors.test.ts) return `false` when they cannot inspect the object. Normalizing the failure keeps it as the cause. |
| Browser storage always works. | Accessing `sessionStorage` can itself throw. Popup sign-in can continue, while starting a redirect returns an availability error. |
| A redirect always contains a usable result. | A whitespace-only token and a JSON array both failed to produce a valid credential. The redirect path now consumes bad records once and returns a typed error. |
| A leading slash is enough for the return path. | With a literal tab in `/\t/path`, URL parsing can interpret the remainder as a different host. [The bridge test](./src/__tests__/server.test.ts) executes the emitted script and checks the resolved origin. The bridge falls back to `/`. |
| The browser decoder returns Unicode text. | A claim containing 🍎 exposed a byte-string conversion error. The [decoder tests](./src/__tests__/credential.test.ts) exercise both UTF-8 paths. |
| A disabled provider button can wait for its SDK. | The button still replays a sign-in that already started. The [Clerk example](./docs/providers/clerk.md) now mounts after both resources load. The [provider tests](./src/__tests__/provider-guides.test.tsx) exercise both loading orders and a remount. |
| A disabled button prevents every repeat press. | Five presses can arrive before React commits the pending state. A synchronous guard now admits one built-in sign-in. |
| An Android launch always leads to a callback. | A throwing launch or a cancelled waiter left the slot occupied. Cleanup now releases only its own request. On API 35, attaching the content view first also avoids a missing insets controller. |
| An Apple cancellation always casts to the Swift error type. | In the macOS harness with Expo’s exception sources, the cast lost code 1001. Domain and code now determine the outcome. Code 1001 in a different domain stays unknown. |
| Sign-out cancels outstanding work. | Calling `signOut()` clears the credential and discards an unread redirect. An already running sign-in can succeed later and set a new credential. A [regression test](./src/__tests__/apple-auth.test.ts) records this boundary. |

No progress guarantee follows from the safety proofs. A browser can leave the page, the SDK can fail to fire an event, and Apple can take an arbitrary time to reply. Replay assumes one page instance with working storage and a single incoming result. The tests use synthetic credentials and simulated providers. They do not establish live service behavior, physical device layout, token authenticity or the security of cryptographic primitives.

## Historical regressions

The audit covers the 24 non-merge `fix:` commits reachable from `v1.2.0`. Across all refs in the checkout, `git log --all --no-merges --grep='^fix:' --format='%s'` returned 88 commits and 49 distinct subjects. Rewritten histories repeat several fixes. The table groups them by behavior. Generated inputs cover variable data, finite cases cover transitions, and package or build checks cover properties of actual artifacts.

| Commits | Property | Test |
| --- | --- | --- |
| `154b1d8`, `c02bcef`, `515879d`, `1c6d357` | The SDK 58 host wins over the fallback. A missing binding explains how to rebuild, and a later lookup can succeed. | [Native lookup](./src/__tests__/native-module.test.ts), [request routing](./src/__tests__/apple-auth.test.ts) |
| `3d0761a` | Only iOS subscribes to revocation. Removing a subscription works on all platforms. | [Request routing](./src/__tests__/apple-auth.test.ts), [React](./src/__tests__/react.test.tsx) |
| `cc34255` | Omitting hook options preserves earlier configuration. Equal scopes by value do not trigger repeated configuration. | [React](./src/__tests__/react.test.tsx), [configuration](./src/__tests__/apple-auth.test.ts) |
| `5cdbb9b`, `08182aa` | Both public APIs retain the original cause of a failure. The web adapter distinguishes blocked, closed and unknown popup errors and retries failed SDK loads. | [Errors](./src/__tests__/errors.test.ts), [requests](./src/__tests__/apple-auth.test.ts), [Apple JS](./src/__tests__/apple-js.test.ts) |
| `e8ab880` | Nonces use Web Crypto or Expo UUIDs. Missing sources fail without calling `Math.random`. | [Nonce](./src/__tests__/nonce.test.ts) |
| `20deea7`, `8ecc642` | The configured HTTPS callback keeps the page origin and reaches the SDK unchanged. Errors report the two actual origins. | [Apple JS](./src/__tests__/apple-js.test.ts) |
| `4ae3aa1` | Returning Clerk users complete the transfer. Failed or missing sessions never activate. | [Provider adapters](./src/__tests__/adapters.test.ts) |
| `010630b`, `db6d0d3` | Swift exceptions expose the expected Expo code and message across known and unknown authorization errors. | [Swift harness](./tests/ios.swift) |
| `0b6829e`, `d62e152` | Android preserves Expo error codes, checks the callback components and state, and settles once on close, back, destruction or completion. | [Form and coordinator](./android/src/test/java/expo/modules/applesignin/AppleSignInTest.kt), [activity](./android/src/test/java/expo/modules/applesignin/AppleActivityTest.kt), [injected JavaScript](./src/__tests__/distribution.test.ts) |
| `c563e16`, `d9264b5` | System bars and cutouts leave room for the activity. The plugin applies the entitlement and the module is registered once. | [Activity](./android/src/test/java/expo/modules/applesignin/AppleActivityTest.kt), [plugin](./src/__tests__/distribution.test.ts), [Android release](./tests/android.sh) |
| `6343ac8`, `a42a0e9`, `acd70a1` | The release archive carries the keep rules, R8 preserves class and member names and JVM descriptors, and the packaged Modules 2.0 list has one entry. | [Android release](./tests/android.sh) |
| `75ecbb0`, `14f74aa`, `18ff71a`, `9daeb44` | The plugin resolves Expo from its host, runs once and preserves existing settings. The package ships its sources, the lockfile resolves one peer set and build failures stop the driver. | [Distribution](./src/__tests__/distribution.test.ts), [installed archive](./internal/verify-package.mjs) |
| `a155efd`, `73ec1bf` | Metro finds nested React Native dependencies and resolves React from the example on POSIX and Windows paths. | [Distribution](./src/__tests__/distribution.test.ts) |
| `109f715`, `8760384` | The example centers the button at five viewport widths and displays the length of synthetic tokens without displaying the token, code or nonce. | [Example in Chromium](./tests/example.e2e.ts) |
| `d1543d5`, `b6cb2cc` | VitePress uses the same docs tree in all three commands and serves canonical paths from the domain root. | [Distribution](./src/__tests__/distribution.test.ts), [docs in Chromium](./tests/docs.e2e.ts) |
| `520e544` | The mark follows the requested size and color, all label and style combinations agree with the preview, and documented runtime names match the exports. | [Mark](./src/__tests__/apple-mark.test.ts), [React](./src/__tests__/react.test.tsx), [docs](./tests/docs.e2e.ts), [exports](./src/__tests__/distribution.test.ts) |

### Restored files

Nineteen distinct `fix: restore` subjects brought back missing files on older branches. These checks exercise the responsibilities that still exist. They allow a file to move or a helper to disappear when the same behavior survives elsewhere.

| Restoration commits | What would fail if the behavior disappeared |
| --- | --- |
| `6bd8e72`, `b3425ea`, `dd84f6f` | [Request tests](./src/__tests__/apple-auth.test.ts) exercise each platform, [React tests](./src/__tests__/react.test.tsx) check shared state and [credential tests](./src/__tests__/credential.test.ts) compare normalized fields. |
| `6ff8d8e`, `cb7bd50` | [Button tests](./src/__tests__/react.test.tsx) exercise each label, style and press outcome. [Mark tests](./src/__tests__/apple-mark.test.ts) check generated sizes and colors. |
| `3e0a30b`, `f51acb7`, `21f669f`, `0233dff` | The [adapters](./src/__tests__/adapters.test.ts), [error mappings](./src/__tests__/errors.test.ts), [nonce sources](./src/__tests__/nonce.test.ts) and [web flows](./src/__tests__/apple-js.test.ts) run against generated inputs. |
| `56557d1`, `7d96720`, `53d0708` | The [Android check](./tests/android.sh) exercises the activity, form parser and coordinator and inspects the packaged classes and registration. |
| `9c3508f`, `a719193`, `b010ef9`, `e7aaf27` | The [Swift harness](./tests/ios.swift) exercises the session, records and exceptions. The [distribution tests](./src/__tests__/distribution.test.ts) check the exposed module and fields. |
| `153d827`, `347ef4a`, `71ed179` | [Distribution tests](./src/__tests__/distribution.test.ts) check the build scripts and Metro resolution. Lint and the [browser suite](./tests/example.e2e.ts) use the example and project configuration. |

The checks don’t preserve obsolete registration mechanisms, the exact filenames on old branches or pixel-level details of earlier pages. Git history can only account for the fixes recorded there.

## What the guide examples test

The [documentation suite](./src/__tests__/documentation.test.ts) parses the JSON, TypeScript and TSX samples, compares imports with public exports, and checks the SDK versions in the requirements table. The [provider suite](./src/__tests__/provider-guides.test.tsx) renders the Clerk component, both Supabase flows and the web and native Firebase examples directly from Markdown. The [backend suite](./src/__tests__/backend-guide.test.ts) runs the server examples with a simulated token verifier and HTTP responses. The tests check what the examples pass to each service and how they handle the reply.

One [redirect test](./src/__tests__/redirect.test.ts) starts with `AppleAuth.request`, intercepts the outgoing URL, posts a synthetic result to `handleAppleWebRedirect` and runs the script from its response. A fresh page hands the raw nonce to a simulated Supabase client once. Retrying on that page or reloading cannot deliver the same result.

An isolated Expo SDK 58 app on Node 24.24.0 imported the provider samples. Metro included all nine source samples on iOS and Android and the eight web-compatible samples in the browser. The installed providers were Clerk Expo 4.18.11, Supabase JS 2.120.1, Firebase 13.5.1 and React Native Firebase Auth 27.2.0. This checks module resolution, while the tests above check how the examples handle provider replies.

A separate offline check ran the server examples with `jose` 6.3.1 and temporary test keys. A local key set stood in for Apple’s public endpoint. The handler accepted the matching sign-in attempt and rejected a different nonce. The generated client secret verified against the test public key with the expected issuer, audience, subject and lifetime.

The example app built for Android ARM64 in debug and release modes and for the iOS simulator without code signing. The APK contained the sign-in activity and marked it as non-exported. The Android release build ran on an API 36 emulator. It found the module and reported the missing configuration when the button was pressed.

In a separate disposable Android build, the WebView loaded a local form in place of Apple’s page. The real activity, form reader and JavaScript callbacks handled first approval, a returning account, cancellation, a mismatched state, a reply with only a code, Close and Back. The app signed in again after those interruptions. The release archive contains no test page.

A live sign-in still needs Apple identifiers, a signed build or registered HTTPS origin, and the provider’s settings. The [local testing guide](./docs/guides/local-testing.md) covers those checks.

## Rerunning the checks

Use the repository root and the installed SDK 58 dependencies. [Contributing](./CONTRIBUTING.md) covers the standard checks and the example setup.

| Command | Scope and prerequisites |
| --- | --- |
| `npm test -- --runInBand --coverage` | Jest runs fast-check, React in jsdom, checks on package metadata and the guide examples. Coverage measures executable code in `src/`. |
| `npm run deps:check` | With npm 11, check both installed dependency trees and their Expo SDK versions. |
| `npm run test:package` | Build first. The check installs the archive with the checkout’s peer dependencies and runs without a registry connection. |
| `npm run test:providers` | Build first. This includes the package check and downloads the test SDKs. Leave port `9099` free for Firebase Auth. |
| `npm run test:mutations` | Run the [Stryker configuration](./stryker.config.json) with three workers. A score below 95% fails the check. |
| `npm run test:e2e` | Chromium checks the development app, the [exported callback](./tests/redirect.e2e.ts) and every page and local link in the production docs. Build the library and install the example dependencies and Chromium first. |
| `npm run test:android` | Use a prebuilt `example/android` project and set `JAVA_HOME` and `ANDROID_HOME`. Robolectric runs API 26, 35 and 37 with JDK 21. R8 runs on the library in isolation. The host supplies the external dependencies. |
| `npm run test:ios` | macOS with Xcode runs the Swift session, error and scope checks using the installed Apple types and Expo exception sources. The harness replaces UIKit and sheet callbacks and omits the Expo record macro. |
| `npm run test:invariants` | Put `z3` on `PATH`. The recorded run used Z3 5.5.0. |
| `npm run benchmark` | Run on an idle machine with the comparison tag available locally. The optional argument selects the Git revision, as in `npm run benchmark -- v1.2.0`. |
| `npm run test:performance` | Run the same comparisons and enforce the minimum throughput ratios. |
| `npm run benchmark:device` | Build first. Follow the [Hermes instructions](./example/README.md#measure-the-library-with-hermes) to run the separate app. |
