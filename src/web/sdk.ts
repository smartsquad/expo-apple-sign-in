import { AppleAuthError, EAppleAuthErrorCode as ECode } from '../errors'

const EScriptPath = '/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js'
const EScript = 'https://appleid.cdn-apple.com' + EScriptPath
const EPreviousScript = 'https://appleid.apple.com' + EScriptPath

export type TAppleJsResponse = {
  authorization?: { code?: string; id_token?: string; state?: string }
  user?: { email?: string; name?: { firstName?: string; lastName?: string } }
}

type TAppleJsAuth = {
  init(config: Record<string, unknown>): void
  signIn(config: Record<string, unknown>): Promise<TAppleJsResponse>
}

function appleAuth(): TAppleJsAuth | undefined {
  return (globalThis as { AppleID?: { auth?: TAppleJsAuth } }).AppleID?.auth
}

let loading: Promise<TAppleJsAuth> | undefined

function loadScript(): Promise<TAppleJsAuth> {
  if (typeof document === 'undefined') {
    throw new AppleAuthError(ECode.NotAvailable, 'Apple JS SDK requires a browser document.')
  }

  loading ??= new Promise<TAppleJsAuth>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${EScript}"],script[src="${EPreviousScript}"]`
    )
    const script = existing ?? document.createElement('script')
    const fail = (message: string) => {
      script.remove()
      reject(new AppleAuthError(ECode.NotAvailable, message))
    }
    script.addEventListener(
      'load',
      () => {
        const auth = appleAuth()
        if (auth) {
          resolve(auth)
        } else {
          fail('Apple JS SDK did not initialize.')
        }
      },
      { once: true }
    )
    script.addEventListener('error', () => fail('Failed to load the Apple JS SDK.'), { once: true })
    if (!existing) {
      script.src = EScript
      script.async = true
      document.head.appendChild(script)
    }
  }).finally(() => {
    loading = undefined
  })

  return loading
}

/** The SDK can reject with a plain object containing an error code. */
function popupError(error: unknown): AppleAuthError {
  let message = ''
  try {
    if (error instanceof AppleAuthError) {
      return error
    }
    const reason = (error as { error?: unknown } | null)?.error
    message = typeof reason === 'string' ? reason : error instanceof Error ? error.message : ''
  } catch {
    // Some SDK errors expose throwing getters. Keep the original rejection as the cause.
  }
  if (/cancel|closed/i.test(message)) {
    return new AppleAuthError(ECode.Canceled, 'The user canceled Apple sign-in.', error)
  }
  if (message === 'popup_blocked_by_browser') {
    return new AppleAuthError(
      ECode.Failed,
      'The browser blocked the Apple sign-in popup. Call signIn from a click handler.',
      error
    )
  }

  return new AppleAuthError(
    ECode.Unknown,
    message ? `Apple sign-in failed: ${message}` : 'Apple sign-in failed.',
    error
  )
}

export async function openPopup(config: Record<string, unknown>): Promise<TAppleJsResponse> {
  const auth = appleAuth() ?? (await loadScript())
  try {
    auth.init(config)

    return await auth.signIn(config)
  } catch (error) {
    throw popupError(error)
  }
}
