# Backend verification

Your server can use Apple’s signed identity token to open a session for the person who just signed in. If [Supabase](/providers/supabase), [Clerk](/providers/clerk) or [Firebase](/providers/firebase) manages your sessions, follow that provider’s exchange flow. The code here is for a server that verifies the Apple credential itself.

## What to verify

[Apple’s verification guide](https://developer.apple.com/documentation/signinwithapple/verifying-a-user) describes the checks that tie a token to your app and the current sign-in attempt.

1. Verify the signature with Apple’s public key for the token’s `kid`. The sample uses the key set at `https://appleid.apple.com/auth/keys` and accepts RS256.
2. Check that the issuer is `https://appleid.apple.com`.
3. Accept the audience you expect for this sign-in. Use the iOS bundle ID for the native sheet and the Services ID for Android and web.
4. Require the expiry time and check that it’s still in the future.
5. Compare the token’s `nonce` claim with the SHA-256 hex digest of the raw nonce for this attempt. Use the verified `sub` claim as the Apple account identifier.

## Tie the nonce to a sign-in attempt

When your server starts the exchange, generate a fresh nonce there. Associate it with the current session, give it a short lifetime and send it to the app over HTTPS. Pass that exact value to `AppleAuth.signIn({ nonce })`. Apple sees the hash and the app gets the raw value back on `credential.nonce`.

On the return request, use the expected nonce from the server’s record. Consume that record once, even if two requests arrive together. Comparing a token with a nonce supplied in the same request checks the pair, but doesn’t tell the server whether it has already accepted that pair. For a full-page web redirect, keep the attempt on the server while the tab is away.

## Verify the token

The sample verifies a token with `jose` and the hash function from `node:crypto`. Install the dependency with `npm install jose`.

```ts [verify-apple-token.ts]
import { createHash } from 'node:crypto'
import { createRemoteJWKSet, jwtVerify } from 'jose'

const EApple = {
  issuer: 'https://appleid.apple.com',
  keysUrl: 'https://appleid.apple.com/auth/keys',
} as const

const appleKeys = createRemoteJWKSet(new URL(EApple.keysUrl))

export type TAppleIdentity = {
  appleUserId: string
  email: string | null
  emailVerified: boolean
  isPrivateEmail: boolean
  realUserStatus: number | null
}

function isTrue(value: unknown): boolean {
  return value === true || value === 'true'
}

export function hashNonce(rawNonce: string): string {
  return createHash('sha256').update(rawNonce).digest('hex')
}

export async function verifyAppleIdentityToken(
  identityToken: string,
  rawNonce: string,
  audiences: string[]
): Promise<TAppleIdentity> {
  const { payload } = await jwtVerify(identityToken, appleKeys, {
    issuer: EApple.issuer,
    audience: audiences,
    algorithms: ['RS256'],
    requiredClaims: ['exp', 'sub', 'nonce'],
  })

  if (payload.nonce !== hashNonce(rawNonce)) {
    throw new Error('The nonce does not match this sign-in attempt.')
  }

  if (typeof payload.sub !== 'string' || !payload.sub.trim()) {
    throw new Error('The identity token has no subject.')
  }

  return {
    appleUserId: payload.sub,
    email: typeof payload.email === 'string' && payload.email ? payload.email : null,
    emailVerified: isTrue(payload.email_verified),
    isPrivateEmail: isTrue(payload.is_private_email),
    realUserStatus: typeof payload.real_user_status === 'number' ? payload.real_user_status : null,
  }
}
```

[`jwtVerify`](https://github.com/panva/jose/blob/main/docs/jwt/verify/interfaces/JWTVerifyOptions.md) checks the signature, issuer, audience and expiry. `requiredClaims` makes a missing expiry, subject or nonce an error. `createRemoteJWKSet` fetches the keys on demand and caches them, so one instance can serve many requests.

Once the route has read and consumed the pending attempt, pass its values to the verifier. In this example the server supplies `attempt` from that record. Only `body` comes from the app.

```ts [sign-in-handler.ts]
import { verifyAppleIdentityToken } from './verify-apple-token'

type TPendingAppleSignIn = {
  rawNonce: string
  clientId: string
}

export async function handleAppleSignIn(
  body: { identityToken: string },
  attempt: TPendingAppleSignIn
): Promise<string> {
  const identity = await verifyAppleIdentityToken(body.identityToken, attempt.rawNonce, [
    attempt.clientId,
  ])

  return identity.appleUserId
}
```

Create the session only after verification succeeds. Treat a supplied name as profile input and validate it before saving it. Keep tokens, authorization codes and nonces out of logs.

## Exchange the authorization code

`credential.authorizationCode` is a single-use code that [expires after five minutes](https://developer.apple.com/documentation/signinwithapple/configuring-your-webpage-for-sign-in-with-apple). If you need a refresh token, send the code to your server immediately. When the credential has no code, start a new sign-in before attempting the exchange.

Apple’s token endpoint also requires a client secret. Your server signs this JWT with the private key from your Sign in with Apple `.p8` file.

- Algorithm `ES256`, with the Key ID in the header as `kid`.
- `iss` is your Team ID, and `sub` is your client ID.
- `aud` is `https://appleid.apple.com`.
- `exp` is at most six months after `iat`.

Use the same client ID you checked in the token’s audience. Keep the private key on the server, outside the app and the repository.

```ts [apple-client-secret.ts]
import { importPKCS8, SignJWT } from 'jose'

function requireEnv(name: string): string {
  const value = process.env[name]

  if (!value) {
    throw new Error(`Missing environment variable ${name}`)
  }

  return value
}

export async function createAppleClientSecret(clientId: string): Promise<string> {
  const privateKey = await importPKCS8(requireEnv('APPLE_PRIVATE_KEY').replace(/\\n/g, '\n'), 'ES256')

  return new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: requireEnv('APPLE_KEY_ID') })
    .setIssuer(requireEnv('APPLE_TEAM_ID'))
    .setSubject(clientId)
    .setAudience('https://appleid.apple.com')
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(privateKey)
}
```

The sample reads the contents of the `.p8` file, including the `BEGIN` and `END` lines, from `APPLE_PRIVATE_KEY`, and turns escaped `\n` sequences back into line breaks, which is how many hosting dashboards store multi-line values. A short lifetime is enough because the secret is created again for each exchange.

Use the [token endpoint](https://developer.apple.com/documentation/signinwithapplerestapi/generate-and-validate-tokens) with the same settings as the original request. Android and web supplied a Return URL, so include that exact `redirect_uri`. Omit it for the native iOS sheet. Read both settings from your server’s configuration.

```ts [exchange-apple-code.ts]
import { createAppleClientSecret } from './apple-client-secret'

type TAppleTokenResponse = {
  refresh_token: string
  id_token: string
}

export async function exchangeAppleCode(
  code: string,
  clientId: string,
  redirectUri?: string
): Promise<TAppleTokenResponse> {
  const response = await fetch('https://appleid.apple.com/auth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: await createAppleClientSecret(clientId),
      code,
      grant_type: 'authorization_code',
      ...(redirectUri ? { redirect_uri: redirectUri } : {}),
    }),
  })

  if (!response.ok) {
    throw new Error(`Apple rejected the authorization code (status ${response.status}).`)
  }

  const tokens = (await response.json()) as Partial<TAppleTokenResponse> | null
  if (
    typeof tokens?.refresh_token !== 'string' ||
    !tokens.refresh_token.trim() ||
    typeof tokens.id_token !== 'string' ||
    !tokens.id_token.trim()
  ) {
    throw new Error('Apple returned an incomplete token response.')
  }

  return { refresh_token: tokens.refresh_token, id_token: tokens.id_token }
}
```

If the request fails or the response is incomplete, leave the account unchanged. A lost response can mean Apple already used the code, so start a fresh sign-in before trying the exchange again.

Verify the returned identity token against the same sign-in attempt before associating the refresh token with an account. Check that its subject matches the verified user. Store the refresh token encrypted on the server so you can revoke it later.

## Private relay emails and real user status

When someone hides their email, Apple gives your app a relay address and forwards mail to their inbox. Store the address as Apple returns it. If you filter email domains, [allow both `private.icloud.com` and `privaterelay.appleid.com`](https://developer.apple.com/news/?id=1ptvdtcm). Existing addresses keep working.

Read `is_private_email` from the verified token to tell whether Apple supplied a relay address. The separate `email_verified` claim tells you whether Apple verified the address. Some accounts have no email, so use the verified `sub` to look up the account.

When present, `real_user_status` is a hint from Apple. A value of `0` means the check is unsupported, `1` means Apple couldn’t tell and `2` means the person is likely real. A new Apple Account can return `1`. [Apple advises against blocking someone on that basis](https://developer.apple.com/documentation/authenticationservices/asauthorizationappleidcredential/realuserstatus).

On iOS, `credential.realUserStatus` reports `'unsupported'`, `'unknown'` or `'likelyReal'`. The Android and web adapters always return `'unknown'` for that field.

## Delete accounts and revoke tokens

Apple’s [account deletion guidance](https://developer.apple.com/support/offering-account-deletion-in-your-app/) requires apps that support account creation to let people initiate deletion in the app. For Sign in with Apple, [revoke the user’s token](https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple) as part of that flow. Use the same client ID and client secret generation code as for the original exchange.

```ts [revoke-apple-token.ts]
import { createAppleClientSecret } from './apple-client-secret'

export async function revokeAppleRefreshToken(refreshToken: string, clientId: string): Promise<void> {
  const response = await fetch('https://appleid.apple.com/auth/revoke', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: await createAppleClientSecret(clientId),
      token: refreshToken,
    }),
  })

  if (!response.ok) {
    throw new Error(`Apple refused to revoke the token (status ${response.status}).`)
  }
}
```

Call it in the same flow that deletes the account record, with the refresh token you stored after the code exchange.

## Related

[Usage](/guides/usage) shows how the app obtains the credential, and [Errors](/guides/errors) lists the codes the library can return. [Apple Developer](/setup/apple-developer) explains how to create the Services ID, the key, and the Key ID used above.
