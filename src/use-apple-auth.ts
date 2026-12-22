import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'

import { AppleAuth, claimWebRedirectReplay, getAuthSnapshot, subscribeToAuth } from './apple-auth'
import { AppleAuthError, isCancelledError, normalizeAppleError } from './errors'
import type {
  TAppleScope,
  TAppleSignInOptions,
  TUseAppleAuthOptions,
  TUseAppleAuthResult,
} from './types'

/** The first mounted consumer claims the result, including under Strict Mode. */
export function useWebRedirectReplay(replay: () => Promise<unknown>): void {
  useEffect(() => {
    if (claimWebRedirectReplay()) {
      replay().catch(() => {})
    }
  }, [replay])
}

/**
 * React hook around {@link AppleAuth}. Passes `clientId`, `redirectUri`, `scopes`, and `webMode` to
 * `AppleAuth.configure` when any of them is set, and clears the credential when Apple revokes it
 * (iOS only). After Apple's web redirect returns to the page, the hook delivers the result once
 * through its normal state (`credential`, `error`).
 *
 * Returns a {@link TUseAppleAuthResult}.
 */
export function useAppleAuth(options: TUseAppleAuthOptions = {}): TUseAppleAuthResult {
  const { treatCancelAsError = false, clientId, redirectUri, scopes, webMode } = options
  const scopesKey = scopes ? scopes.join(',') : undefined
  const { credential, isConfigured } = useSyncExternalStore(
    subscribeToAuth,
    getAuthSnapshot,
    getAuthSnapshot
  )
  const [pending, setPending] = useState(0)
  const [error, setError] = useState<AppleAuthError | null>(null)
  const [isAvailable, setIsAvailable] = useState(false)

  useEffect(() => {
    if (
      clientId !== undefined ||
      redirectUri !== undefined ||
      scopesKey !== undefined ||
      webMode !== undefined
    ) {
      const nextScopes =
        scopesKey === '' ? [] : (scopesKey?.split(',') as TAppleScope[] | undefined)
      AppleAuth.configure({ clientId, redirectUri, scopes: nextScopes, webMode })
    }
  }, [clientId, redirectUri, scopesKey, webMode])

  useEffect(() => {
    let cancelled = false
    AppleAuth.isAvailable()
      .catch(() => false)
      .then((value) => {
        if (!cancelled) {
          setIsAvailable(value)
        }
      })

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const subscription = AppleAuth.addRevokeListener(AppleAuth.signOut)

    return () => subscription.remove()
  }, [])

  const signIn = useCallback(
    async (signInOptions?: TAppleSignInOptions) => {
      setPending((count) => count + 1)
      setError(null)
      try {
        return await AppleAuth.signIn(signInOptions)
      } catch (caught) {
        const normalized = normalizeAppleError(caught)
        if (isCancelledError(normalized) && !treatCancelAsError) {
          return null
        }
        setError(normalized)
        throw normalized
      } finally {
        setPending((count) => count - 1)
      }
    },
    [treatCancelAsError]
  )

  useWebRedirectReplay(signIn)

  const signOut = useCallback(async () => {
    await AppleAuth.signOut()
    setError(null)
  }, [])

  return {
    signIn,
    signOut,
    credential,
    isLoading: pending > 0,
    error,
    isAvailable,
    isConfigured,
  }
}
