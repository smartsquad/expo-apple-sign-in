/** Error codes used by {@link AppleAuthError} on every platform. */
export const EAppleAuthErrorCode = {
  Canceled: 'ERR_REQUEST_CANCELED',
  Failed: 'ERR_REQUEST_FAILED',
  NotConfigured: 'ERR_NOT_CONFIGURED',
  NotAvailable: 'ERR_NOT_AVAILABLE',
  MissingIdentityToken: 'ERR_MISSING_IDENTITY_TOKEN',
  InvalidResponse: 'ERR_INVALID_RESPONSE',
  Unknown: 'ERR_REQUEST_UNKNOWN',
} as const

/** Alias of {@link EAppleAuthErrorCode}. */
export const AppleAuthErrorCode = EAppleAuthErrorCode

/** Union of the {@link EAppleAuthErrorCode} values. */
export type TAppleAuthErrorCodeValue =
  (typeof EAppleAuthErrorCode)[keyof typeof EAppleAuthErrorCode]

/** Alias of {@link TAppleAuthErrorCodeValue}. */
export type AppleAuthErrorCodeValue = TAppleAuthErrorCodeValue

/**
 * Normalized Sign in with Apple error. `code` is an `ERR_*` string such as `ERR_REQUEST_CANCELED`,
 * and `cause` keeps the original error when there is one.
 */
export class AppleAuthError extends Error {
  readonly code: string
  readonly cause?: unknown

  constructor(code: string, message: string, cause?: unknown) {
    super(message)
    this.name = 'AppleAuthError'
    this.code = code
    this.cause = cause
  }
}

/** Type guard for {@link AppleAuthError}. */
export function isAppleAuthError(error: unknown): error is AppleAuthError {
  try {
    return error instanceof AppleAuthError
  } catch {
    // A bridge proxy can lose access to its prototype during teardown.
    return false
  }
}

/**
 * True for a user cancellation: an {@link AppleAuthError} with code `ERR_REQUEST_CANCELED`, or any
 * object whose `code` is `ERR_REQUEST_CANCELED`, `ERR_CANCELED`, or `1001`
 * (`ASAuthorizationError.canceled`).
 */
export function isCancelledError(error: unknown): boolean {
  try {
    const code = (error as { code?: unknown } | null)?.code

    return (
      code === EAppleAuthErrorCode.Canceled ||
      code === 'ERR_CANCELED' ||
      code === '1001' ||
      code === 1001
    )
  } catch {
    return false
  }
}

/**
 * Converts any thrown value into an {@link AppleAuthError}, returning an `AppleAuthError`
 * unchanged. A `cancel` mention in `code`, `name`, or `message` maps to `ERR_REQUEST_CANCELED`, an
 * `ERR_*` `code` is kept, and a `message` of the form `ERR_X: details` is split into code and
 * message. Anything else becomes `ERR_REQUEST_UNKNOWN`.
 */
export function normalizeAppleError(error: unknown): AppleAuthError {
  const fallback = 'Apple sign-in failed'
  try {
    if (isAppleAuthError(error)) {
      return error
    }
    if (typeof error === 'object' && error !== null) {
      const { code, message, name } = error as Record<string, unknown>
      if (
        code === 1001 ||
        code === '1001' ||
        [code, name, message].some((value) => typeof value === 'string' && /cancel/i.test(value))
      ) {
        return new AppleAuthError(
          EAppleAuthErrorCode.Canceled,
          'The user canceled Apple sign-in.',
          error
        )
      }

      const detail = typeof message === 'string' ? message : ''
      if (typeof code === 'string' && code.startsWith('ERR_')) {
        return new AppleAuthError(code, detail || fallback, error)
      }
      const parsed = detail.match(/^(ERR_[A-Z0-9_]+):\s*(.*)$/)
      if (parsed) {
        return new AppleAuthError(parsed[1], parsed[2] || detail, error)
      }
      if (error instanceof Error) {
        return new AppleAuthError(EAppleAuthErrorCode.Unknown, detail, error)
      }
    }
  } catch {
    // A native error can expose bridge properties that throw when read.
  }

  return new AppleAuthError(EAppleAuthErrorCode.Unknown, fallback, error)
}
