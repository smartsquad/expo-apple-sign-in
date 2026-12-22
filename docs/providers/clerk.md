# Clerk

Use `signInWithClerk` to turn an Apple identity token into a Clerk session. The adapter calls `AppleAuth.signIn()`, passes the token to Clerk’s `oauth_token_apple` strategy and calls `setActive` when you supply it and Clerk creates a session.

Clerk documents this strategy for iOS. If you also ship Android or web, check the Services ID guidance below before relying on the same exchange there.

Clerk ships its own `useSignInWithApple` hook in `@clerk/expo/apple`. That hook is iOS only and needs `expo-apple-authentication` and `expo-crypto`. The adapter follows the same exchange without either package and uses the same native button as the other platforms.

## Install

Install Clerk's Expo SDK and the secure store that holds the session token.

::: code-group

```sh [npm]
npx expo install @clerk/expo expo-secure-store
```

```sh [yarn]
yarn expo install @clerk/expo expo-secure-store
```

```sh [pnpm]
pnpm expo install @clerk/expo expo-secure-store
```

```sh [bun]
bunx expo install @clerk/expo expo-secure-store
```

:::

Check that `@clerk/expo` and `expo-secure-store` appear alongside `expo-apple-sign-in` in the `plugins` array in your [Expo config](/setup/expo). Rebuild the development client after adding the plugins. If npm flags an older Clerk release as incompatible with SDK 58, update `@clerk/expo`. [Version 4.18.11](https://www.npmjs.com/package/@clerk/expo/v/4.18.11) includes SDK 58 in its peer range.

This example uses the Apple credential directly. If your app also opens Clerk’s hosted sign-in page, follow the [Clerk Expo quickstart](https://clerk.com/docs/expo/getting-started/quickstart) for the browser packages.

## Configure the Clerk dashboard

1. Open the **Native applications** page, add an iOS application, and enter your **App ID Prefix** (the Apple Team ID) and your **Bundle ID**.
2. Under **SSO connections**, enable **Apple**.
3. Before you go to production, switch the Apple connection to custom credentials. Production instances need your Apple **Services ID**, the **Private Key** (the contents of the `.p8` file including the `BEGIN` and `END` lines), your **Team ID**, and your **Key ID**. Keep the `.p8` file out of your repository and out of the app.

The [Apple Developer](/setup/apple-developer) page explains where the Team ID, Services ID, and key come from.

## Wire up the provider

`ClerkProvider` wraps the app and receives your publishable key and the token cache.

```tsx [app/_layout.tsx]
import { ClerkProvider } from '@clerk/expo'
import { tokenCache } from '@clerk/expo/token-cache'
import { Slot } from 'expo-router'
import type { ReactElement } from 'react'

export default function RootLayout(): ReactElement {
  return (
    <ClerkProvider
      publishableKey={process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY as string}
      tokenCache={tokenCache}>
      <Slot />
    </ClerkProvider>
  )
}
```

## Sign in with Apple

In Clerk's Core 3 SDK, `useSignIn()` from `@clerk/expo` returns the new SignInFuture API, where `create()` returns an `{ error }` object instead of throwing. `signInWithClerk` expects the classic resources, which Clerk still ships at `@clerk/expo/legacy`. Import `useSignIn` and `useSignUp` from there. Both hooks report `isLoaded`, and the resources are usable only after it is `true`.

Wait for both hooks to load before you mount `AppleButton`. After a web redirect, the button calls `onPress` on mount even when `disabled` is set. If the handler returns early while Clerk loads, it misses the chance to exchange the token. Once Clerk is ready, use `disabled` to prevent another press during the exchange.

```tsx [components/AppleSignIn.tsx]
import { useSignIn, useSignUp } from '@clerk/expo/legacy'
import { AppleButton, isCancelledError, signInWithClerk } from 'expo-apple-sign-in'
import { useState, type ReactElement } from 'react'
import { ActivityIndicator, Text, View } from 'react-native'

export function AppleSignIn(): ReactElement {
  const { isLoaded: isSignInLoaded, signIn, setActive } = useSignIn()
  const { isLoaded: isSignUpLoaded, signUp } = useSignUp()
  const [message, setMessage] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  if (!isSignInLoaded || !isSignUpLoaded) {
    return <ActivityIndicator />
  }

  const handlePress = async (): Promise<void> => {
    setPending(true)
    setMessage(null)
    try {
      const { createdSessionId } = await signInWithClerk({ signIn, signUp, setActive })
      if (!createdSessionId) {
        setMessage('Clerk did not create a session.')
      }
    } catch (error) {
      if (!isCancelledError(error)) {
        setMessage(error instanceof Error ? error.message : 'Sign in with Apple failed.')
      }
    } finally {
      setPending(false)
    }
  }

  return (
    <View>
      <AppleButton onPress={handlePress} disabled={pending} />
      {message ? <Text>{message}</Text> : null}
    </View>
  )
}
```

`signInWithClerk` resolves with `{ credential, createdSessionId }`. It calls `setActive({ session })` for you when a session id exists and `setActive` is provided, and `createdSessionId` is `null` when Clerk created no session. The adapter throws an `AppleAuthError` with code `ERR_MISSING_IDENTITY_TOKEN` if Apple returns no token. Pass sign-in options such as `scopes` as the second argument.

## How an existing Apple user gets a session

The adapter first calls `signUp.create({ strategy: 'oauth_token_apple', token, firstName, lastName })`, passing the name Apple returned on the first authorization. When the Apple Account already belongs to a Clerk user, that call succeeds but leaves the external account marked `transferable` and creates no session. The adapter then calls `signIn.create({ transfer: true })` and uses the session of that sign-in, which is the same step Clerk's `useSignInWithApple` performs. Without it, returning users would receive `createdSessionId: null`.

If `signUp.create` throws (for example because the instance restricts sign-ups), the adapter calls `signIn.create({ strategy: 'oauth_token_apple', token })` and returns that session. When that sign-in is itself only `transferable`, the adapter rethrows the original sign-up error so your handler sees the reason sign-up failed.

Clerk verifies the identity token itself, so the adapter sends no nonce to Clerk. The library still hashes the nonce for Apple, which is covered in [Usage](/guides/usage#sign-in).

::: warning Android and web
Clerk documents `oauth_token_apple` for native iOS. On Android and web the token's audience is your Services ID, and Clerk does not document that case. The adapter runs on those platforms, but test sign-in against your own Clerk instance on each platform you ship before you rely on it. The [Android](/setup/android) and [Web](/setup/web) pages cover the platform setup.
:::

## Web redirect mode

When you [redirect the tab to Apple](/setup/web#how-redirect-sign-in-works), mount the component above on the page the person returns to. The first button or hook to mount claims the response. A separate `useAppleAuth` on a parent screen can claim it before Clerk loads, so let the provider button handle this page on its own.

If you use your own control, wait for both Clerk resources, then check `AppleAuth.hasWebRedirectResult()`. When it returns `true`, call `signInWithClerk` once. It picks up the result without opening another sheet.

## Next steps

- [Errors](/guides/errors) lists the codes `AppleAuthError` can carry.
- [Backend verification](/guides/backend) applies if you also run your own server next to Clerk.
