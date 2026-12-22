import * as fc from 'fast-check'

import {
  AppleAuthError,
  EAppleAuthErrorCode as ECode,
  isAppleAuthError,
  isCancelledError,
  normalizeAppleError,
} from '../errors'
import { text } from './mocks/runtime'

it('keeps both error guards usable when the bridge cannot read an error', async () => {
  await fc.assert(
    fc.property(fc.jsonValue(), (reason) => {
      const fail = (): never => {
        throw reason
      }
      const unreadable = new Proxy({}, { getPrototypeOf: fail, get: fail })
      const revoked = Proxy.revocable({}, {})
      revoked.revoke()
      for (const cause of [unreadable, revoked.proxy]) {
        expect(isAppleAuthError(cause)).toBe(false)
        expect(isCancelledError(cause)).toBe(false)
        const normalized = normalizeAppleError(cause)
        expect(normalized.code).toBe(ECode.Unknown)
        expect(normalized.cause === cause).toBe(true)
      }
    })
  )
})

it('preserves the original cause and is idempotent on every normalized error', async () => {
  await fc.assert(
    fc.property(
      fc.oneof(
        fc.jsonValue(),
        text.map((value) => new Error(value))
      ),
      (cause) => {
        const error = normalizeAppleError(cause)
        expect(isAppleAuthError(error)).toBe(true)
        expect(error.cause).toBe(cause)
        expect(normalizeAppleError(error)).toBe(error)
        if (
          cause instanceof Error &&
          !/cancel/i.test(cause.message) &&
          !/^ERR_/.test(cause.message)
        ) {
          expect(error).toMatchObject({ code: ECode.Unknown, message: cause.message })
        }
      }
    ),
    { examples: [[new Error('network down')], [null]] }
  )
})

it('normalizes native and legacy Kotlin messages without wrapping an AppleAuthError twice', async () => {
  expect(normalizeAppleError(new Error('ERR_EMPTY:'))).toMatchObject({
    code: 'ERR_EMPTY',
    message: 'ERR_EMPTY:',
  })
  const codes = Object.values(ECode).filter((code) => code !== ECode.Canceled)
  await fc.assert(
    fc.property(fc.constantFrom(...codes), fc.nat(), (code, n) => {
      const message = 'Request failed ' + n
      for (const cause of [
        Object.assign(new Error(message), { code }),
        new Error(code + ': ' + message),
      ]) {
        const error = normalizeAppleError(cause)
        expect(error).toMatchObject({ code, message })
        expect(error.cause).toBe(cause)
      }
      const original = new AppleAuthError(code, message)
      expect(normalizeAppleError(original)).toBe(original)
    })
  )
})

it('uses the fallback for untyped failures and preserves only complete native error prefixes', async () => {
  const unknown = { code: ECode.Unknown, message: 'Apple sign-in failed' }
  const callable = Object.assign(() => {}, { code: 'ERR_OTHER' })
  for (const cause of [
    null,
    false,
    'cancel',
    callable,
    { message: 'untyped' },
    { code: 'OTHER' },
  ]) {
    expect(normalizeAppleError(cause)).toMatchObject({ ...unknown, cause })
  }
  const code = 'ERR_PROVIDER'
  for (const message of [undefined, false, 123, ['cancel'], { invalid: true }]) {
    const cause = { code, message }
    expect(normalizeAppleError(cause)).toMatchObject({ ...unknown, code, cause })
  }
  await fc.assert(
    fc.property(fc.nat(), (index) => {
      const detail = code + ': failed ' + index
      for (const message of ['prefix ' + detail, detail + '\nsecond line']) {
        expect(normalizeAppleError(new Error(message))).toMatchObject({
          code: ECode.Unknown,
          message,
        })
      }
    })
  )
})

it('recognizes every native cancellation code and cancellation text in each supported field', async () => {
  for (const value of [
    null,
    undefined,
    {},
    Object.defineProperty({}, 'code', {
      get() {
        throw new Error('inaccessible')
      },
    }),
  ]) {
    expect(isCancelledError(value)).toBe(false)
  }
  for (const code of [ECode.Canceled, 'ERR_CANCELED', 1001, '1001']) {
    expect(isCancelledError({ code })).toBe(true)
    expect(isCancelledError(new AppleAuthError(String(code), 'closed'))).toBe(true)
    expect(isCancelledError(normalizeAppleError({ code }))).toBe(true)
  }
  await fc.assert(
    fc.property(text, fc.constantFrom('code', 'name', 'message'), (prefix, key) => {
      const error = normalizeAppleError({ [key]: prefix + 'CaNCelled' })
      expect(error.code).toBe(ECode.Canceled)
      expect(error.message).toBe('The user canceled Apple sign-in.')
    })
  )
})
