import { AppleAuthError, EAppleAuthErrorCode } from './errors'
import type { TAppleCredential, TAppleRealUserStatus, TNativeSignInResult } from './types'

export function asString(value: unknown): string | null {
  return typeof value === 'string' ? value.trim() || null : null
}

function realUserStatus(value: TNativeSignInResult['realUserStatus']): TAppleRealUserStatus {
  if (value === 'likelyReal' || value === '2') {
    return 'likelyReal'
  }

  // Apple's raw value is 0. Keep accepting 3 for callers using the older mapping.
  return value === 'unsupported' || value === '0' || value === '3' ? 'unsupported' : 'unknown'
}

export function readJsonObject(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== 'string') {
    return null
  }
  try {
    const value: unknown = JSON.parse(raw)
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

/** Decoding provides missing profile fields. The caller's backend verifies the signature. */
export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const payload = token.split('.', 2)[1]
  if (!payload) {
    return null
  }
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/')
    if (typeof atob !== 'function') {
      const { Buffer } = globalThis as {
        Buffer?: { from(value: string, encoding: string): { toString(encoding: string): string } }
      }

      return readJsonObject(Buffer?.from(base64, 'base64').toString('utf8'))
    }
    const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))
    if (/[\u0080-\u00ff]/.test(binary)) {
      const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))

      return readJsonObject(new TextDecoder().decode(bytes))
    }

    return readJsonObject(binary)
  } catch {
    return null
  }
}

export function toAppleCredential(result: TNativeSignInResult, rawNonce: string): TAppleCredential {
  const identityToken = asString(result?.identityToken)
  if (!identityToken) {
    throw new AppleAuthError(
      EAppleAuthErrorCode.MissingIdentityToken,
      'Apple did not return an identity token. The user may have canceled, or the Services ID / App ID is misconfigured.'
    )
  }

  const id = asString(result.user)
  const email = asString(result.email)
  const claims = id && email ? null : decodeJwtPayload(identityToken)

  return {
    identityToken,
    authorizationCode: asString(result.authorizationCode),
    nonce: rawNonce,
    state: asString(result.state),
    user: {
      id: id ?? asString(claims?.sub),
      email: email ?? asString(claims?.email),
      givenName: asString(result.givenName),
      familyName: asString(result.familyName),
      middleName: asString(result.middleName),
      namePrefix: asString(result.namePrefix),
      nameSuffix: asString(result.nameSuffix),
      nickname: asString(result.nickname),
    },
    realUserStatus: realUserStatus(result.realUserStatus),
  }
}
