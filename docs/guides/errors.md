# Errors

Choose how to handle a dismissal before you display an error. When the person closes Apple’s sheet, `AppleAuth.signIn()` rejects with `ERR_REQUEST_CANCELED`, `AppleAuth.request()` resolves with `{ type: 'cancelled' }`, and `AppleButton` calls `onCancel`. By default, the [hook](/guides/hook#cancel-behavior) returns `null` and leaves the screen clear.

## Codes

Use `EAppleAuthErrorCode` or its alias `AppleAuthErrorCode` to compare codes at runtime. The type `TAppleAuthErrorCodeValue`, also exported as `AppleAuthErrorCodeValue`, is the union of the seven values below.

| Constant | Code | When you’ll see it |
|---|---|---|
| `Canceled` | `ERR_REQUEST_CANCELED` | The person closed the sheet, popup or Android activity. Apple can also send `user_cancelled_authorize` on a redirect. |
| `Failed` | `ERR_REQUEST_FAILED` | Another native request is running, the browser blocked the popup, or the redirect no longer matches a pending request. |
| `NotConfigured` | `ERR_NOT_CONFIGURED` | The Services ID or Return URL is missing. On web the URL must use HTTPS and match the page’s origin. |
| `NotAvailable` | `ERR_NOT_AVAILABLE` | The native module is missing, there’s no browser document, Apple JS failed to load, or the browser denied storage for a redirect. |
| `MissingIdentityToken` | `ERR_MISSING_IDENTITY_TOKEN` | A reply contained only an authorization code, or the identity token was missing or blank. |
| `InvalidResponse` | `ERR_INVALID_RESPONSE` | iOS returned an unexpected credential, or Android received an unreadable form or the wrong state. |
| `Unknown` | `ERR_REQUEST_UNKNOWN` | Apple JS returned an unfamiliar error, or the native SDK raised an unrecognized exception. |

Android treats a form as a cancellation when `state` is missing or all three of `id_token`, `code` and `user` are absent. On a web redirect, a missing or mismatched state produces `ERR_REQUEST_FAILED` even if Apple also sent a cancellation. The [web error table](/setup/web#errors-on-web) explains how to distinguish these cases.

If you see `ERR_REQUEST_FAILED` before the sheet opens, check whether another request is running and whether the app has a window or an Android application context. The same code covers [native authorization failures](/reference/modules#how-errors-reach-javascript) and a missing source of secure randomness.

## AppleAuthError

`AppleAuthError` extends `Error`. Its constructor is `new AppleAuthError(code, message, cause?)` and its `name` is `'AppleAuthError'`.

| Field | Type | What it contains |
|---|---|---|
| `code` | `string` | Usually one of the codes above. The library preserves other native `ERR_*` codes, so keep a default branch. |
| `message` | `string` | A description of what went wrong. |
| `cause` | `unknown` | The original rejection when the library wrapped one. A configuration error raised by the library may have no cause. |

For failures, `AppleAuth.request()` includes the cause in the error response. `AppleAuth.signIn()` carries it on the thrown error. A cancellation has no cause in either public result.

## Helpers

`isAppleAuthError(error)` tests whether the value is an instance of `AppleAuthError` and narrows its type. If the native bridge can no longer read the error’s prototype, the guard returns `false`.

`isCancelledError(error)` checks the `code` property for `ERR_REQUEST_CANCELED`, `ERR_CANCELED` or the Apple cancellation code `1001`, as a number or a string.

`normalizeAppleError(error)` returns an existing `AppleAuthError` unchanged. For other values it applies the following rules in order.

1. If `code` is `1001` or `'1001'`, or if `code`, `name` or `message` contains “cancel” in any case, the result has the code `ERR_REQUEST_CANCELED`.
2. If `code` starts with `ERR_`, the result keeps that code and the message when available.
3. For an older Android message such as `ERR_REQUEST_FAILED: details`, the library separates the code from the text.
4. Anything else becomes `ERR_REQUEST_UNKNOWN`.

## When the provider rejects the credential

Apple can finish sign-in while your app still has no session. Once the adapter starts the exchange, your provider’s error handling applies.

- [Supabase](/providers/supabase#sign-in-with-the-adapter) can resolve with an error. Check `data.error` before using the session or saving the person’s name.
- [Firebase](/providers/firebase) passes a rejected exchange back to your handler. Catch it around `signInWithFirebase`.
- [Clerk](/providers/clerk#how-an-existing-apple-user-gets-a-session) can return `createdSessionId: null`. Check the ID before navigating. A failed transfer or `setActive` call rejects the adapter’s promise.

A custom `onPress` owns these outcomes. The button’s `onError` handles its built-in Apple flow.

## Handle errors

```ts [lib/safe-sign-in.ts]
import { AppleAuth, EAppleAuthErrorCode, isAppleAuthError, isCancelledError } from 'expo-apple-sign-in'
import type { TAppleCredential } from 'expo-apple-sign-in'

export async function signInOrExplain(): Promise<TAppleCredential | null> {
  try {
    return await AppleAuth.signIn()
  } catch (error) {
    if (isCancelledError(error)) {
      return null
    }

    if (isAppleAuthError(error)) {
      switch (error.code) {
        case EAppleAuthErrorCode.NotConfigured:
          console.warn('Set clientId and redirectUri with AppleAuth.configure.')
          break
        case EAppleAuthErrorCode.NotAvailable:
          console.warn('Sign in with Apple is unavailable in this environment.')
          break
        default:
          console.warn(`${error.code}: ${error.message}`)
      }
    }

    throw error
  }
}
```

If you prefer not to catch exceptions, `AppleAuth.request()` returns the same information as a value. See [request and signIn](/guides/usage#request-and-signin). For fixes to the problems that cause these codes, see [Troubleshooting](/reference/troubleshooting).
