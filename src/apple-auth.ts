import { Platform } from 'react-native'

import { toAppleCredential } from './credential'
import {
  AppleAuthError,
  EAppleAuthErrorCode as ECode,
  isCancelledError,
  normalizeAppleError,
} from './errors'
import { generateNonce, sha256Hex } from './nonce'
import { getNativeAppleModule, web } from './platform'
import type {
  TAppleAuthConfig,
  TAppleAuthResponse,
  TAppleCredential,
  TAppleCredentialState,
  TAppleEventSubscription,
  TAppleScope,
  TAppleSignInOptions,
  TExpoAppleSignInNativeModule,
  TUseAppleAuthResult,
} from './types'

// MARK: - State

const config: TAppleAuthConfig = {}
type TAuthSnapshot = Pick<TUseAppleAuthResult, 'credential' | 'isConfigured'>
let snapshot: TAuthSnapshot = { credential: null, isConfigured: Platform.OS === 'ios' }
let webRedirect: TAppleAuthResponse | null | undefined
let replayClaimed = false
const listeners = new Set<() => void>()

const ECredentialStates = ['revoked', 'authorized', 'notFound', 'transferred'] as const
const EDefaultScopes: TAppleScope[] = ['name', 'email']
const EMissingNativeModuleMessage =
  'ExpoAppleSignIn native module is not linked. JS alone is not enough: add plugins: ["expo-apple-sign-in"], confirm ios/*.swift and android/.../*.kt exist in the package, then rebuild the development client (pod install / expo prebuild --clean + expo run:ios). Metro reload cannot load a native module.'

function requestError(code: string, message: string, cause?: unknown): TAppleAuthResponse {
  return { type: 'error', code, message, cause }
}

function nativeAvailable(native: TExpoAppleSignInNativeModule | null): boolean {
  try {
    return Boolean(native?.isAvailable())
  } catch {
    return false
  }
}

/** Undefined means unread, null means the tab has no result left to deliver. */
function loadWebRedirect(action: 'read' | 'discard' = 'read'): void {
  if (Platform.OS !== 'web' || webRedirect !== undefined) {
    return
  }
  try {
    if (typeof sessionStorage === 'undefined') {
      return
    }
    webRedirect = web.consumeWebRedirectResult()
  } catch {
    // Some browsers deny access to sessionStorage even when popup sign-in works.
    webRedirect = null
  }
  if (action === 'read' && webRedirect?.type === 'success') {
    setCredential(webRedirect.data)
  }
}

/** React reads this snapshot without consuming a redirect during render. */
export function getAuthSnapshot(): TAuthSnapshot {
  return snapshot
}

/** Only the first mounted consumer may replay a pending result. */
export function claimWebRedirectReplay(): boolean {
  if (!AppleAuth.hasWebRedirectResult()) {
    return false
  }
  replayClaimed = true

  return true
}

function notifyListeners(credential = snapshot.credential): void {
  const isConfigured = AppleAuth.isConfigured()
  if (credential !== snapshot.credential || isConfigured !== snapshot.isConfigured) {
    snapshot = { credential, isConfigured }
  }
  for (const listener of listeners) {
    listener()
  }
}

function setCredential(credential: TAppleCredential | null): void {
  if (snapshot.credential !== credential) {
    notifyListeners(credential)
  }
}

export function subscribeToAuth(listener: () => void): () => void {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

// MARK: - Public API

/**
 * Signs in on iOS, Android and web. Each platform receives the SHA-256 hash of
 * the nonce. The credential contains the raw value for your provider.
 */
export const AppleAuth = {
  /**
   * Sets defaults and preserves fields you omit. Android and web need a Services ID
   * and an HTTPS redirect URI. Web redirects need a route that accepts Apple's POST.
   */
  configure(next: TAppleAuthConfig): void {
    const { clientId, redirectUri, scopes, webMode } = next
    if (clientId !== undefined) {
      config.clientId = clientId
    }
    if (redirectUri !== undefined) {
      config.redirectUri = redirectUri
    }
    if (scopes !== undefined) {
      config.scopes = scopes.slice()
    }
    if (webMode !== undefined) {
      config.webMode = webMode
    }
    notifyListeners()
  },

  /** Returns a copy of the current configuration. */
  getConfig(): TAppleAuthConfig {
    return config.scopes ? { ...config, scopes: config.scopes.slice() } : { ...config }
  },

  /** Always true on iOS. On Android and web, true once `clientId` and `redirectUri` are set. */
  isConfigured(): boolean {
    return Platform.OS === 'ios' || Boolean(config.clientId && config.redirectUri)
  },

  /** Returns true while a web redirect result awaits a sign-in call in this tab. */
  hasWebRedirectResult(): boolean {
    loadWebRedirect()

    return Boolean(webRedirect && !replayClaimed)
  },

  /** Checks for a browser document on web or an available native module on iOS and Android. */
  async isAvailable(): Promise<boolean> {
    return Platform.OS === 'web'
      ? web.isWebAppleAvailable()
      : nativeAvailable(getNativeAppleModule())
  },

  /**
   * Returns a credential with the raw nonce. Dismissing the sheet rejects with
   * `ERR_REQUEST_CANCELED`. Use {@link AppleAuth.request} to handle outcomes as values.
   */
  async signIn(options: TAppleSignInOptions = {}): Promise<TAppleCredential> {
    const response = await AppleAuth.request(options)
    if (response.type === 'success') {
      return response.data
    }
    if (response.type === 'cancelled') {
      throw new AppleAuthError(ECode.Canceled, 'The user canceled Apple sign-in.')
    }

    throw new AppleAuthError(response.code, response.message, response.cause)
  },

  /** Resolves to success, cancellation or an error that retains the original cause. */
  async request(options: TAppleSignInOptions = {}): Promise<TAppleAuthResponse> {
    const os = Platform.OS
    if (os === 'web') {
      loadWebRedirect()
      if (webRedirect) {
        const response = webRedirect
        webRedirect = null

        return response
      }
    }

    const { clientId, redirectUri, scopes, webMode } = config
    if ((os === 'android' || os === 'web') && (!clientId || !redirectUri)) {
      return requestError(
        ECode.NotConfigured,
        `AppleAuth.configure({ clientId, redirectUri }) is required on ${os}. clientId is the Apple Services ID.`
      )
    }

    try {
      const native = os === 'web' ? null : getNativeAppleModule()
      if (os !== 'web' && !native) {
        return requestError(ECode.NotAvailable, EMissingNativeModuleMessage)
      }
      if (native ? !nativeAvailable(native) : !web.isWebAppleAvailable()) {
        return requestError(
          ECode.NotAvailable,
          'Sign in with Apple is not available on this device.'
        )
      }

      // One random draw supplies disjoint 32-byte nonce and 16-byte state values.
      const random = options.nonce == null && options.state == null ? generateNonce(48) : undefined
      const rawNonce = options.nonce ?? random?.slice(0, 64) ?? generateNonce()
      const params = {
        clientId,
        redirectUri,
        nonce: sha256Hex(rawNonce),
        state: options.state ?? random?.slice(64) ?? generateNonce(16),
        scopes: (options.scopes ?? scopes ?? EDefaultScopes).slice(),
      }
      const result = native
        ? await native.signIn(params)
        : await web.webSignIn({ ...params, rawNonce, mode: webMode ?? 'popup' })
      const data = toAppleCredential(result, rawNonce)
      setCredential(data)

      return { type: 'success', data }
    } catch (error) {
      const normalized = normalizeAppleError(error)
      if (isCancelledError(normalized)) {
        return { type: 'cancelled' }
      }

      return requestError(normalized.code, normalized.message, normalized.cause)
    }
  },

  /** Returns the credential from the last successful sign-in, kept in memory only, or null. */
  getCurrentCredential(): TAppleCredential | null {
    loadWebRedirect()

    return snapshot.credential
  },

  /** Asks Apple on iOS and resolves to `'unknown'` if the iOS module is unavailable. */
  async getCredentialState(userId: string): Promise<TAppleCredentialState> {
    const native = Platform.OS === 'ios' ? getNativeAppleModule() : null
    if (!native) {
      return 'unknown'
    }
    const state = await native.getCredentialState(userId)

    return (
      ECredentialStates.find((value, index) => value === state || String(index) === state) ??
      'unknown'
    )
  },

  /** Listens for revocation on iOS. Call `remove()` on unmount on every platform. */
  addRevokeListener(listener: () => void): TAppleEventSubscription {
    const native = Platform.OS === 'ios' ? getNativeAppleModule() : null

    return typeof native?.addListener === 'function'
      ? native.addListener('credentialRevoked', listener)
      : { remove() {} }
  },

  /**
   * Clears the local credential and any unread web result. Sign out of your own
   * Supabase, Clerk, or Firebase session separately.
   */
  async signOut(): Promise<void> {
    if (Platform.OS === 'web') {
      loadWebRedirect('discard')
      webRedirect = null
    }
    setCredential(null)
  },
}
