import { asString, readJsonObject, toAppleCredential } from '../credential'
import { AppleAuthError, EAppleAuthErrorCode as ECode } from '../errors'
import { EWebRedirectStorage as EKeys } from '../server'
import type {
  TAppleAuthResponse,
  TAppleWebMode,
  TNativeSignInParams,
  TNativeSignInResult,
} from '../types'
import { openPopup, type TAppleJsResponse } from './sdk'

type TWebSignInParams = TNativeSignInParams & { rawNonce: string; mode: TAppleWebMode }

function profile(
  user?: TAppleJsResponse['user'] | null
): Pick<TNativeSignInResult, 'email' | 'givenName' | 'familyName'> {
  return {
    email: user?.email ?? null,
    givenName: user?.name?.firstName ?? null,
    familyName: user?.name?.lastName ?? null,
  }
}

export function isWebAppleAvailable(): boolean {
  return typeof document !== 'undefined'
}

/** A callback on another origin cannot hand the response back to this tab. */
export function assertWebRedirectUri(redirectUri: string): void {
  let url: URL | undefined
  try {
    url = new URL(redirectUri)
  } catch {
    // Relative and malformed URLs use the same configuration error as non-HTTPS URLs.
  }
  if (url?.protocol !== 'https:') {
    throw new AppleAuthError(
      ECode.NotConfigured,
      'AppleAuth.configure({ redirectUri }) requires an absolute HTTPS URL.'
    )
  }
  const origin = globalThis.window?.location?.origin
  if (origin && url.origin !== origin) {
    throw new AppleAuthError(
      ECode.NotConfigured,
      `Web redirectUri origin (${url.origin}) must match this page (${origin}). Register a Return URL on ${origin} for the Services ID and pass it to AppleAuth.configure.`
    )
  }
}

/** iPadOS Safari can report a Mac user agent with multiple touch points. */
export function prefersWebRedirect(
  userAgent = globalThis.navigator?.userAgent ?? '',
  maxTouchPoints = globalThis.navigator?.maxTouchPoints ?? 0
): boolean {
  return (
    /Android|iPhone|iPad|iPod/i.test(userAgent) ||
    (/Macintosh/i.test(userAgent) && maxTouchPoints > 1)
  )
}

export async function webSignIn(params: TWebSignInParams): Promise<TNativeSignInResult> {
  const { clientId, redirectUri, scopes, mode, nonce, state, rawNonce } = params
  if (!clientId || !redirectUri) {
    throw new AppleAuthError(
      ECode.NotConfigured,
      'AppleAuth.configure({ clientId, redirectUri }) is required on web.'
    )
  }
  assertWebRedirectUri(redirectUri)
  const unique = new Set<string>()
  for (const value of scopes) {
    unique.add(value === 'fullName' ? 'name' : value)
  }
  const scope = [...unique].join(' ')
  if (mode === 'redirect' || (mode === 'auto' && prefersWebRedirect())) {
    const query = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code id_token',
      response_mode: 'form_post',
      state,
      nonce,
    })
    if (scope) {
      query.set('scope', scope)
    }

    return startRedirect(query, state, rawNonce)
  }

  const response = await openPopup({
    clientId,
    redirectURI: redirectUri,
    scope,
    nonce,
    state,
    usePopup: true,
  })
  const { id_token, code, state: echoedState } = response?.authorization ?? {}
  const identityToken = asString(id_token)
  if (!identityToken) {
    throw new AppleAuthError(ECode.MissingIdentityToken, 'Apple JS SDK returned no identity token.')
  }

  return {
    identityToken,
    authorizationCode: code ?? null,
    state: echoedState ?? state,
    user: null,
    ...profile(response.user),
    realUserStatus: 'unknown',
  }
}

// MARK: - Redirect

function startRedirect(query: URLSearchParams, state: string, rawNonce: string): Promise<never> {
  try {
    const { pathname, search, hash } = window.location
    sessionStorage.setItem(
      EKeys.pending,
      JSON.stringify({ state, rawNonce, returnTo: pathname + search + hash })
    )
  } catch (error) {
    throw new AppleAuthError(
      ECode.NotAvailable,
      'Web redirect sign-in needs sessionStorage and a browser window.',
      error
    )
  }
  window.location.assign(`https://appleid.apple.com/auth/authorize?${query}`)

  // Apple returns to a new page. Only that page can complete the request.
  return new Promise<never>(() => {})
}

function failure(message: string, code: string = ECode.Failed): TAppleAuthResponse {
  return { type: 'error', code, message }
}

/** Consume both records before validation so even a malformed reply is delivered only once. */
export function consumeWebRedirectResult(): TAppleAuthResponse | null {
  if (typeof sessionStorage === 'undefined') {
    return null
  }
  const rawResult = sessionStorage.getItem(EKeys.result)
  if (rawResult === null) {
    return null
  }
  const rawPending = sessionStorage.getItem(EKeys.pending)
  sessionStorage.removeItem(EKeys.result)
  sessionStorage.removeItem(EKeys.pending)

  const posted = readJsonObject(rawResult)
  if (!posted) {
    return failure('Apple sign-in returned a result that this page could not read.')
  }
  const pending = readJsonObject(rawPending)
  if (typeof pending?.state !== 'string' || typeof pending.rawNonce !== 'string') {
    return failure(
      'Apple sign-in returned to a tab with no pending sign-in. Start the sign-in again from this tab.'
    )
  }
  if (posted.state !== pending.state) {
    return failure('Apple sign-in returned a state that does not match this page.')
  }
  if (typeof posted.error === 'string' && posted.error) {
    return /cancel|closed|access_denied/i.test(posted.error)
      ? { type: 'cancelled' }
      : failure(`Apple sign-in failed: ${posted.error}`, ECode.Unknown)
  }
  const identityToken = asString(posted.id_token)
  if (!identityToken) {
    return failure('Apple did not return an identity token.', ECode.MissingIdentityToken)
  }

  const data = toAppleCredential(
    {
      identityToken,
      authorizationCode: typeof posted.code === 'string' ? posted.code : null,
      state: pending.state,
      ...profile(readJsonObject(posted.user)),
    },
    pending.rawNonce
  )

  return { type: 'success', data }
}
