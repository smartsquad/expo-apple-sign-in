# Usage

Use `AppleAuth` when your screen already has a sign-in control. It returns the same credential on iOS, Android and web. You decide whether to send it to an auth provider or to your server. For a ready-made control, see [Apple button](/guides/button). For loading and error state in React, see [useAppleAuth](/guides/hook).

## Configure

iOS signs in with the App ID of your app and needs no configuration. Android and web use a Services ID as `clientId` and an HTTPS `redirectUri` registered for that Services ID in the Apple Developer portal. Call `configure` once at startup, before the first sign-in.

```ts [lib/apple-auth.ts]
import { AppleAuth } from 'expo-apple-sign-in'

AppleAuth.configure({
  clientId: 'com.example.app.web',
  redirectUri: 'https://app.example.com/auth/apple',
  scopes: ['name', 'email'],
  webMode: 'auto',
})
```

`configure` updates the fields you pass. It skips `undefined`, so a later call can change one setting without losing the others. `AppleAuth.getConfig()` returns a copy, including a separate scopes array. Defaults such as `['name', 'email']` apply when sign-in starts and may be absent from that copy.

`AppleAuth.isConfigured()` always returns `true` on iOS. On Android and web it checks that `clientId` and `redirectUri` have values. It cannot confirm what you registered with Apple.

The browser uses `'popup'` by default. Choose `'redirect'` to send the whole tab to Apple, or `'auto'` to do that on mobile browsers and keep the popup on desktop. Both choices need a server at `redirectUri` that can [answer Apple’s POST](/setup/web#answer-apple-s-post).

::: warning Web redirect URI
On web, `redirectUri` must have the same origin as the page that starts the sign-in. A different origin makes the call fail with `ERR_NOT_CONFIGURED` before Apple opens. See [Troubleshooting](/reference/troubleshooting#web-redirect-uri-points-at-another-origin).
:::

## Check availability

`AppleAuth.isAvailable()` returns a `Promise<boolean>`. On web it is `true` when a browser document exists. On iOS and Android it is `true` when the native module is linked, and `false` when the module is missing, for example in Expo Go, or when the native call throws.

```ts [lib/apple-available.ts]
import { AppleAuth } from 'expo-apple-sign-in'

export async function canShowAppleSignIn(): Promise<boolean> {
  const available = await AppleAuth.isAvailable()

  return available && AppleAuth.isConfigured()
}
```

## Sign in

`AppleAuth.signIn(options?)` opens the Apple sheet on iOS, an in-app WebView on Android, and on web the Apple JS popup or, with `webMode: 'redirect'`, a full-page redirect. It resolves with an `AppleCredential` and rejects with an [`AppleAuthError`](/guides/errors) otherwise.

```ts [lib/sign-in.ts]
import { AppleAuth, generateNonce } from 'expo-apple-sign-in'
import type { TAppleCredential } from 'expo-apple-sign-in'

export async function signInWithApple(): Promise<TAppleCredential> {
  const nonce = generateNonce()

  return AppleAuth.signIn({
    nonce,
    scopes: ['name', 'email'],
  })
}
```

Call `AppleAuth.signIn()` with no arguments to use the defaults. You can override any of these values for one attempt.

| Option | Type | Default | Description |
|---|---|---|---|
| `nonce` | `string` | generated | Raw, unhashed nonce. The library hashes it with SHA-256 before Apple sees it and returns the same raw value on `credential.nonce`. Never hash it yourself. |
| `state` | `string` | generated | Opaque value that Apple echoes back. A random 16-byte hex value is generated when you omit it. |
| `scopes` | `AppleScope[]` | configured scopes | Overrides the scopes from `configure` for this call. `'name'` and `'fullName'` request the same data. |

When you omit `nonce`, `generateNonce()` draws 32 random bytes and returns 64 hex characters. Pass your own raw nonce if your server issued one. Leave `state` out to generate a fresh value for each sign-in. If you supply it yourself, use a unique, nonempty string for each attempt.

Android compares the returned state with the original and reports a mismatch as `ERR_INVALID_RESPONSE`. A full-page web redirect checks the pending state in this tab and reports a mismatch as `ERR_REQUEST_FAILED`.

Scopes keep their first requested order. Asking for both `'name'` and `'fullName'` requests the name once. An empty array sends no scopes on iOS and web. Android falls back to `name email` when its scope string is empty.

On iOS and Android only one sign-in runs at a time. A call made while another one is pending rejects with `ERR_REQUEST_FAILED`, and its message says that a Sign in with Apple request is already in progress. In popup mode on web, call `signIn` from a click or press handler. Browsers block popups that no user gesture opened, and a blocked Apple popup rejects with `ERR_REQUEST_FAILED` and a message that asks for a click handler. In redirect mode the promise never settles, because the page leaves for Apple, and no user gesture is needed.

### What the credential contains

| Field | Type | Meaning |
|---|---|---|
| `identityToken` | `string` | JWT signed by Apple. Send it to your backend or auth provider. |
| `authorizationCode` | `string \| null` | Single-use code that a server can exchange for tokens. |
| `nonce` | `string` | The raw nonce that was hashed for Apple. Pass it unchanged to Supabase and Firebase. |
| `state` | `string \| null` | The `state` value Apple echoed back. |
| `user.id` | `string \| null` | Stable Apple user identifier. |
| `user.email` | `string \| null` | Email address, possibly a private relay address. |
| `user.givenName` | `string \| null` | First name. |
| `user.familyName` | `string \| null` | Last name. |
| `user.middleName` | `string \| null` | Middle name. iOS only. |
| `user.namePrefix` | `string \| null` | Name prefix, such as a title. iOS only. |
| `user.nameSuffix` | `string \| null` | Name suffix. iOS only. |
| `user.nickname` | `string \| null` | Nickname. iOS only. |
| `realUserStatus` | `'unknown' \| 'likelyReal' \| 'unsupported'` | Apple's signal that the account belongs to a real person. Only iOS reports it. Android and web return `'unknown'`. |

On iOS, `middleName`, `namePrefix`, `nameSuffix`, and `nickname` come from the full name Apple returns on the first authorization, and each one is `null` when Apple leaves that part empty. Android and web always return `null` for them, because Apple's web flow sends only the first and last name. The library reads `user.id` and `user.email` from the identity token when the platform did not return them, so both are usually filled. That decoding does not verify the signature. Your backend still has to verify the token, as described in [Backend verification](/guides/backend).

::: warning Save the name on first approval
Apple can supply the person’s name when they first authorize your app. Later responses usually have no name fields, and the name never appears inside the identity token. Save the parts you received and leave the stored name alone when Apple omits them.

The email claim can still be present on later sign-ins, including a private relay address. Some managed accounts have no email address. Use the verified subject to identify the account. Apple explains the distinction in [Receiving a user’s identity token](https://developer.apple.com/documentation/signinwithapple/receiving-a-users-identity-token).
:::

Send the name with the sign-in request so your server can associate it with the [verified Apple identity](/guides/backend). The example omits the profile entirely when neither name is available.

```ts [lib/store-profile.ts]
import { AppleAuth } from 'expo-apple-sign-in'

export async function signInAndStoreName(): Promise<void> {
  const credential = await AppleAuth.signIn()
  const { givenName, familyName } = credential.user

  const response = await fetch('https://api.example.com/sign-in/apple', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      identityToken: credential.identityToken,
      nonce: credential.nonce,
      profile: givenName || familyName ? { givenName, familyName } : undefined,
    }),
  })
  if (!response.ok) {
    throw new Error('The server could not complete sign-in.')
  }
}
```

## request and signIn

`signIn` and `request` run the same flow. They differ only in how they report the outcome.

`signIn` is built on `request`. It resolves with the credential on success. It throws `AppleAuthError` with the code `ERR_REQUEST_CANCELED` when the person dismisses the sheet, and it throws an `AppleAuthError` that carries the original `code` and `message` when the flow fails. Choose it when you want the usual `try`/`catch` shape, and when you pass the call to an [adapter](/reference/api#adapters).

`request` never rejects. It catches every error, including configuration errors, and resolves with a discriminated union: `{ type: 'success', data }`, `{ type: 'cancelled' }`, or `{ type: 'error', code, message, cause }`. Choose it when a cancel is a normal outcome that you do not want to treat as an exception. `cause` holds the original error when the library wrapped one. The helpers `isSuccessResponse`, `isCancelledResponse`, and `isErrorResponse` narrow the union.

```ts [lib/request.ts]
import { AppleAuth, isCancelledResponse, isErrorResponse, isSuccessResponse } from 'expo-apple-sign-in'
import type { TAppleCredential } from 'expo-apple-sign-in'

export async function requestAppleCredential(): Promise<TAppleCredential | null> {
  const response = await AppleAuth.request()

  if (isSuccessResponse(response)) {
    return response.data
  }

  if (isCancelledResponse(response)) {
    return null
  }

  if (isErrorResponse(response)) {
    console.warn(`Apple sign-in failed with ${response.code}: ${response.message}`)
  }

  return null
}
```

## Pick up a web redirect result

With `webMode: 'redirect'` or `'auto'`, web sign-in [leaves the page for Apple](/setup/web#how-redirect-sign-in-works) and returns through your server route. `AppleButton` and `useAppleAuth` replay the sign-in when they mount, so they need no extra code. Code that renders neither one on the page the user returns to has to check for the result itself. `AppleAuth.hasWebRedirectResult()` is `true` while a result waits and nothing has claimed it, and `AppleAuth.signIn()` then returns it without leaving the page.

```tsx [components/AppleRedirectResult.tsx]
import { useEffect } from 'react'
import { AppleAuth, isCancelledError } from 'expo-apple-sign-in'
import type { TAppleCredential } from 'expo-apple-sign-in'

type TAppleRedirectResultProps = {
  onCredential: (credential: TAppleCredential) => void
}

export function AppleRedirectResult({ onCredential }: TAppleRedirectResultProps) {
  useEffect(() => {
    if (!AppleAuth.hasWebRedirectResult()) {
      return
    }

    AppleAuth.signIn()
      .then(onCredential)
      .catch((error: unknown) => {
        if (!isCancelledError(error)) {
          console.warn('Apple sign-in failed', error)
        }
      })
  }, [onCredential])

  return null
}
```

A startup function outside React can use the same check. If you use an adapter, wait for the provider to load and call the adapter once. It calls `AppleAuth.signIn()` itself, so calling both would start a second request. A stored result takes precedence over new options and can arrive before `AppleAuth.configure` runs.

## Read the last credential

`AppleAuth.getCurrentCredential()` returns the last successful credential, or `null`. A cancellation or failed retry leaves the previous credential in place. After a successful web redirect you can read the credential before a handler claims the response. Reading it does not exchange the token or establish a session.

The credential lives in memory and disappears after sign-out or a restart. Persist your own session and the verified Apple user ID if you need them later.

## Check the credential state

`AppleAuth.getCredentialState(userId)` returns one of `'authorized'`, `'revoked'`, `'notFound'`, `'transferred'`, or `'unknown'`.

On iOS the call asks Apple about `userId`. Android and web have no such API, so the call always resolves `'unknown'` there, and iOS does the same when the native module is missing. Run the check at iOS startup, with the Apple user id you stored, to find out whether the person revoked access.

The example treats `'revoked'` and `'notFound'` as a reason to sign the person out. Any other state, including `'unknown'`, keeps the session, so the same code is safe to run on Android and web.

```ts [lib/credential-state.ts]
import { AppleAuth } from 'expo-apple-sign-in'

export async function needsAppleSignInAgain(appleUserId: string): Promise<boolean> {
  const state = await AppleAuth.getCredentialState(appleUserId)

  return state === 'revoked' || state === 'notFound'
}
```

## Listen for revocation

On iOS, Apple notifies a running app when the person revokes the app’s access in Apple Account settings. `AppleAuth.addRevokeListener(listener)` calls `listener` when that notification arrives and returns a subscription with a `remove()` method. Call `remove()` when you no longer need the listener. On Android and web the listener never fires, and `remove()` does nothing.

```tsx [components/AppleRevokeWatcher.tsx]
import { useEffect } from 'react'
import { AppleAuth } from 'expo-apple-sign-in'

type TAppleRevokeWatcherProps = {
  onRevoked: () => void
}

export function AppleRevokeWatcher({ onRevoked }: TAppleRevokeWatcherProps) {
  useEffect(() => {
    const subscription = AppleAuth.addRevokeListener(() => {
      void AppleAuth.signOut()
      onRevoked()
    })

    return () => subscription.remove()
  }, [onRevoked])

  return null
}
```

Pass a stable `onRevoked`, for example one wrapped in `useCallback`, so the effect does not subscribe again on every render. The listener only runs while the app is running and subscribed, so keep the startup check with `getCredentialState` as well. The [useAppleAuth hook](/guides/hook) subscribes on its own and clears its `credential` when the event fires.

## Sign out

`AppleAuth.signOut()` clears the credential in every mounted hook. On web it also discards a redirect result that has already arrived in this tab, so a component that mounts later cannot sign the user back in with that result. A sign-in still in progress can finish after sign-out. End your own session with Supabase, Clerk, Firebase, or your server as well.

```ts [lib/sign-out.ts]
import { AppleAuth } from 'expo-apple-sign-in'

export async function signOutOfApple(): Promise<void> {
  await AppleAuth.signOut()
}
```

## Next steps

Handle failures with the [error codes](/guides/errors#codes), verify the token on your server with [Backend verification](/guides/backend), or pass the credential to a provider through an adapter: [Supabase](/providers/supabase), [Clerk](/providers/clerk), or [Firebase](/providers/firebase). Every signature is listed in the [API reference](/reference/api).
