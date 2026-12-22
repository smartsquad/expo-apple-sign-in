# Apple Sign In Example

This Expo SDK 58 app loads the library from its parent folder. It shows the Apple user ID, the email when available and the length of the identity token. The token itself stays off the screen. When Apple revokes access on iOS, the app clears the credential and replaces the profile with a message.

<p>
  <img alt="Supports Expo iOS" src="https://img.shields.io/badge/iOS-4630EB.svg?style=flat-square&logo=APPLE&labelColor=999999&logoColor=fff" />
  <img alt="Supports Expo Android" src="https://img.shields.io/badge/Android-4630EB.svg?style=flat-square&logo=ANDROID&labelColor=A4C639&logoColor=fff" />
  <img alt="Supports Expo Web" src="https://img.shields.io/badge/web-4630EB.svg?style=flat-square&logo=GOOGLE-CHROME&labelColor=4285F4&logoColor=fff" />
</p>

## Run the example

Start at the repository root. Installing the root package builds the config plugin and the server entry point. The example has its own dependencies because it runs as a separate Expo app.

```sh
npm install
cd example
npm install
npm run start
```

| Script | What it does |
| --- | --- |
| `npm run start` | Expo CLI |
| `npm run web` | Web dev server on port `43180` (popup sign-in only) |
| `npm run web:export` | Static web export to `example/dist` |
| `npm run web:serve` | Export, then serve it on port `43181` and answer Apple's POST |
| `npm run ios` | Build and open the iOS app. |
| `npm run android` | Build and open the Android app. |

## Try it without an Apple account

From the repository root, run `npm run test:e2e:example` after [installing Chromium](../CONTRIBUTING.md#browser-tests). The tests submit sample Apple responses to the local web server. They cover the first sign-in, a returning user, cancellation and malformed replies. The [provider checks](../CONTRIBUTING.md#check-the-package-a-user-installs) use a local Firebase account and simulated Supabase responses.

## Set up sign-in

iOS uses the app’s bundle identifier. Enable Sign in with Apple for that App ID and build the app with your development team. Both native platforms need development builds because Expo Go can’t load `ExpoAppleSignIn`. You can try the interface in a browser without a native build.

For Android and web, register a Services ID and an HTTPS Return URL with Apple. Set these variables before starting Expo.

```sh
export EXPO_PUBLIC_APPLE_SERVICE_ID=com.example.app.web
export EXPO_PUBLIC_APPLE_REDIRECT_URI=https://app.example.com/auth/callback
```

You can also put these values in `example/.env`. Export the app again after a change. With either value missing, pressing the button on Android or web shows the configuration error.

## Try a browser redirect

The example uses `webMode: 'auto'`. Most desktop browsers open a popup. Mobile browsers leave the page for Apple and come back through a POST to the Return URL. The Expo development server on port `43180` can’t answer that POST.

Run `npm run web:serve` from `example/` to export the app and serve it on port `43181`. Point an HTTPS tunnel at that port and register a Return URL on the tunnel’s exact origin. Apple requires a domain name and won’t accept `localhost` or an IP address. The [local testing guide](https://exsi.smartsquad.io/guides/local-testing.html) walks through the tunnel and both native builds.

The example stops after Apple returns a credential. For a provider session, use the [Supabase](https://exsi.smartsquad.io/providers/supabase.html), [Clerk](https://exsi.smartsquad.io/providers/clerk.html) or [Firebase](https://exsi.smartsquad.io/providers/firebase.html) example. Pass the raw `credential.nonce` to Supabase or Firebase. Clerk uses the identity token.

## Measure the library with Hermes

From the repository root, run `npm run build` and `npm run benchmark:device`. You need Git with the `v1.2.0` tag, `tar` and a native build environment. The script prints the path of a separate app under `agent-tools/release-check`. It installs the npm archive and copies the earlier JavaScript sources alongside it. Both versions use the same native module.

Open the printed directory and run one of these commands with an emulator, simulator or device available.

```sh
NODE_ENV=production npx expo run:android --variant release
NODE_ENV=production npx expo run:ios --configuration Release
```

The app shows the median time in microseconds per call. The left number is for `v1.2.0` and the right number is for the installed package. The comparison starts when the app opens and requires no sign-in. Leave the Services ID and Return URL unset to include the Android configuration error. See [Verification](../VERIFICATION.md) for the sample sizes and results.
