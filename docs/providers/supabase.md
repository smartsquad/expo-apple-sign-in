# Supabase

Once Apple returns a credential, Supabase can [exchange the identity token for a session](https://supabase.com/docs/reference/javascript/auth-signinwithidtoken). The exchange is the same on iOS, Android and web. On web, your choice of [popup or redirect](/setup/web#choose-a-web-mode) still determines how the browser gets the credential from Apple.

Two failures can look like a successful sign-in on the device. Supabase can reject a token if you left an app identifier out of the dashboard, and a profile update can fail after Supabase has created the session. The example below handles each result separately.

## Configure the Supabase dashboard

Open **Authentication**, then **Sign In / Providers**, then **Apple**, and enable the provider. Supabase checks the `aud` claim of every identity token against the **Client IDs** field, so that field has to list every identifier your app signs in with:

- The bundle ID of each iOS build, for example `com.example.app`, plus variants such as `com.example.app.dev`.
- The Services ID you pass as `clientId` to `AppleAuth.configure` on Android and web, for example `com.example.app.web`. Separate the values with commas.

Do not add `host.exp.Exponent`. That identifier belongs to Expo Go, and this library needs a development build. See [Requirements](/getting-started/requirements).

Sign-in with a token needs no OAuth secret. The `.p8` key and the secret derived from it (which Supabase asks you to rotate every six months) apply only to Supabase's own redirect-based OAuth flow, which this page does not use. If you still need the Services ID and the app identifiers, the [Apple Developer](/setup/apple-developer) page explains where they come from.

## Install the client

Add `expo-apple-sign-in` as described in [Installation](/getting-started/installation), then add the Supabase client. If you’re on an older Node release, check `node --version` first. [Supabase JS 2.120.1](https://www.npmjs.com/package/@supabase/supabase-js/v/2.120.1) requires Node 22 or later.

::: code-group

```sh [npm]
npx expo install @supabase/supabase-js
```

```sh [yarn]
yarn expo install @supabase/supabase-js
```

```sh [pnpm]
pnpm expo install @supabase/supabase-js
```

```sh [bun]
bunx expo install @supabase/supabase-js
```

:::

The samples import the client from `lib/supabase.ts`. Session persistence for React Native is configured on the client the way Supabase's Expo guide describes, and the adapter does not depend on it.

```ts [lib/supabase.ts]
import { createClient } from '@supabase/supabase-js'

export const supabase = createClient(
  process.env.EXPO_PUBLIC_SUPABASE_URL as string,
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY as string
)
```

## Sign in with the adapter

`signInWithSupabase(supabase)` runs `AppleAuth.signIn()`, then calls `supabase.auth.signInWithIdToken({ provider: 'apple', token: credential.identityToken, nonce: credential.nonce })`. It resolves with `{ credential, data }`. It throws an `AppleAuthError` with code `ERR_MISSING_IDENTITY_TOKEN` if Apple returns no token.

Because the adapter does the sign-in itself, call it from `onPress` of `AppleButton`. When you pass `onPress`, the button skips its own `AppleAuth.signIn()` call, so the user sees one Apple sheet.

`data` is the value Supabase returns, which is a `{ data, error }` object. Supabase reports a rejected token through `error` instead of throwing, so read it before you treat the sign-in as successful.

```tsx [components/AppleSignIn.tsx]
import type { AuthTokenResponse } from '@supabase/supabase-js'
import { AppleButton, isCancelledError, signInWithSupabase } from 'expo-apple-sign-in'
import { useState, type ReactElement } from 'react'
import { Text, View } from 'react-native'

import { supabase } from '../lib/supabase'

export function AppleSignIn(): ReactElement {
  const [message, setMessage] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const handlePress = async (): Promise<void> => {
    setPending(true)
    setMessage(null)
    try {
      const { credential, data } = await signInWithSupabase(supabase)
      const { error } = data as AuthTokenResponse
      if (error) {
        setMessage(error.message)

        return
      }

      const { givenName, familyName } = credential.user
      if (givenName || familyName) {
        const fullName = [givenName, familyName].filter(Boolean).join(' ')
        const { error: profileError } = await supabase.auth.updateUser({
          data: { full_name: fullName, given_name: givenName, family_name: familyName },
        })
        if (profileError) {
          setMessage('You signed in, but we couldn’t save your name.')
        }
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

`isCancelledError` returns `true` when the user dismisses the Apple sheet, which is not a failure worth showing. The [Errors](/guides/errors) page lists the other codes.

## Sign in manually

If you want to own the Supabase call, let `AppleButton` run the sign-in and use `onSuccess`. The button passes the credential to `onSuccess`, and you send `identityToken` and the raw `nonce` yourself.

```tsx [components/AppleSignInManual.tsx]
import { AppleButton } from 'expo-apple-sign-in'
import type { TAppleCredential } from 'expo-apple-sign-in'
import { useState, type ReactElement } from 'react'
import { Text, View } from 'react-native'

import { supabase } from '../lib/supabase'

export function AppleSignInManual(): ReactElement {
  const [message, setMessage] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const handleSuccess = async (credential: TAppleCredential): Promise<void> => {
    setPending(true)
    setMessage(null)
    try {
      const { error } = await supabase.auth.signInWithIdToken({
        provider: 'apple',
        token: credential.identityToken,
        nonce: credential.nonce,
      })
      if (error) {
        setMessage(error.message)
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Supabase sign-in failed.')
    } finally {
      setPending(false)
    }
  }

  return (
    <View>
      <AppleButton
        disabled={pending}
        onSuccess={handleSuccess}
        onError={(error) => setMessage(error.message)}
      />
      {message ? <Text>{message}</Text> : null}
    </View>
  )
}
```

`onError` receives an `AppleAuthError`, and a cancel goes to `onCancel` instead, so it never reaches `onError`. Do not use `signInWithSupabase` and `onSuccess` together, because both would start a sign-in.

::: warning Do not hash the nonce again
`credential.nonce` is the raw value. The library already sent its SHA-256 hash to Apple, and Supabase hashes the raw value you pass and compares the result with the `nonce` claim inside the token. Passing a hash makes the comparison fail. If you supply your own nonce through `AppleAuth.signIn({ nonce })`, give it unhashed as well.
:::

## Keep the user's name

Apple returns the full name only the first time a person authorizes your app, and never inside the identity token. `credential.user.givenName` and `credential.user.familyName` are `null` on every later sign-in, so save them in the same call chain that created the session. The adapter sample above does that with `supabase.auth.updateUser`, which writes `full_name`, `given_name`, and `family_name` to the user's metadata. The email, which can be a private relay address, is already part of the Supabase user created from the token.

If the profile update fails, keep the name until you can retry it. A later sign-in may supply only an [email address from the identity token](/guides/usage#what-the-credential-contains).

## Web redirect mode

With `webMode: 'redirect'` or `'auto'`, web sign-in [leaves the page for Apple](/setup/web#how-redirect-sign-in-works) and returns through a server route. Keep `signInWithSupabase` in the `onPress` of `AppleButton`. The button calls it again when the page loads after the return, and the adapter receives Apple's result without a second sheet. Without `AppleButton`, call `signInWithSupabase` at startup when `AppleAuth.hasWebRedirectResult()` is `true`. [Usage](/guides/usage#pick-up-a-web-redirect-result) has a runnable example.

## Next steps

- [Backend verification](/guides/backend) for the checks Supabase performs on your behalf, if you also run your own server.
- [Android](/setup/android) and [Web](/setup/web) for the Services ID and redirect URI that Supabase must list in **Client IDs**.
