import * as fc from 'fast-check'
import { Platform } from 'react-native'

import { AppleAuth, getAuthSnapshot, subscribeToAuth } from '../apple-auth'
import { EAppleAuthErrorCode as ECode } from '../errors'
import { getNativeAppleModule } from '../native-module'
import { sha256Hex } from '../nonce'
import type { TAppleAuthConfig, TExpoAppleSignInNativeModule } from '../types'
import { isWebAppleAvailable, webSignIn } from '../web/apple-js'
import { scopes, service, stubGlobal, text } from './mocks/runtime'

jest.mock('../native-module')
jest.mock('../web/apple-js')

const getNative = jest.mocked(getNativeAppleModule)
const available = jest.mocked(isWebAppleAvailable)
const web = jest.mocked(webSignIn)
const native = {
  isAvailable: jest.fn(),
  signIn: jest.fn(),
  getCredentialState: jest.fn(),
  addListener: jest.fn(),
} satisfies TExpoAppleSignInNativeModule
const result = { identityToken: 'token', user: 'user', email: 'test@example.com' }
const defaults: TAppleAuthConfig = {
  clientId: '',
  redirectUri: '',
  scopes: ['name', 'email'],
  webMode: 'popup',
}
const patch = fc.record(
  {
    clientId: fc.option(text, { nil: undefined }),
    redirectUri: fc.option(text, { nil: undefined }),
    scopes: fc.option(scopes, { nil: undefined }),
    webMode: fc.option(fc.constantFrom('popup', 'redirect', 'auto'), { nil: undefined }),
  },
  { requiredKeys: [] }
)

beforeEach(async () => {
  jest.resetAllMocks()
  Platform.OS = 'ios'
  getNative.mockReturnValue(native)
  native.isAvailable.mockReturnValue(true)
  native.signIn.mockResolvedValue(result)
  available.mockReturnValue(true)
  web.mockResolvedValue(result)
  AppleAuth.configure(defaults)
  await AppleAuth.signOut()
})

it('keeps the last defined value of each option and notifies once until unsubscribe', async () => {
  await fc.assert(
    fc.property(fc.array(patch, { minLength: 1 }), (updates) => {
      AppleAuth.configure(defaults)
      const notify = jest.fn()
      const unsubscribe = subscribeToAuth(notify)
      const expected = { ...defaults }
      try {
        for (const update of updates) {
          AppleAuth.configure(update)
          for (const [key, value] of Object.entries(update)) {
            if (value !== undefined) {
              Object.assign(expected, { [key]: value })
            }
          }
          expect(AppleAuth.getConfig()).toEqual(expected)
          for (const os of ['ios', 'android', 'web'] as const) {
            Platform.OS = os
            expect(AppleAuth.isConfigured()).toBe(
              os === 'ios' || !!(expected.clientId && expected.redirectUri)
            )
          }
        }
      } finally {
        unsubscribe()
      }
      AppleAuth.configure({})
      expect(notify).toHaveBeenCalledTimes(updates.length)
    })
  )
})

it('keeps the same React snapshot when only scopes change and detaches listeners', () => {
  const before = getAuthSnapshot()
  const listener = jest.fn()
  const remove = subscribeToAuth(listener)
  AppleAuth.configure({ scopes: [] })
  expect(getAuthSnapshot()).toBe(before)
  remove()
  AppleAuth.configure({ scopes: ['name'] })
  expect(listener).toHaveBeenCalledTimes(1)
})

it('isolates configured scopes from both input and output arrays', async () => {
  await fc.assert(
    fc.property(scopes, (values) => {
      const input = [...values]
      AppleAuth.configure({ scopes: input })
      input.push('name')
      AppleAuth.getConfig().scopes?.push('email')
      expect(AppleAuth.getConfig().scopes).toEqual(values)
    })
  )
})

it.each(['ios', 'android', 'web'] as const)(
  'routes %s with one configuration snapshot and the raw nonce on the result',
  async (os) => {
    Platform.OS = os
    await fc.assert(
      fc.asyncProperty(
        text,
        text,
        scopes,
        fc.option(scopes, { nil: undefined }),
        fc.constantFrom('auto', 'redirect', 'popup'),
        async (nonce, state, configured, override, webMode) => {
          jest.clearAllMocks()
          const config = os === 'ios' ? { clientId: '', redirectUri: '' } : service
          AppleAuth.configure({ ...config, scopes: configured, webMode })
          const requested = override?.slice()
          const request = AppleAuth.request({ nonce, state, scopes: requested })
          requested?.push('name')
          AppleAuth.configure({ clientId: 'another.client', scopes: [] })
          const response = await request
          expect(response).toMatchObject({
            type: 'success',
            data: { nonce, identityToken: result.identityToken },
          })
          expect(AppleAuth.getCurrentCredential()).toBe(
            response.type === 'success' && response.data
          )
          const params = {
            ...config,
            nonce: sha256Hex(nonce),
            state,
            scopes: override ?? configured,
          }
          if (os === 'web') {
            expect(web).toHaveBeenCalledWith({ ...params, mode: webMode, rawNonce: nonce })
            expect(getNative).not.toHaveBeenCalled()
          } else {
            expect(native.signIn).toHaveBeenCalledWith(params)
            expect(getNative).toHaveBeenCalledTimes(1)
            expect(web).not.toHaveBeenCalled()
          }
        }
      )
    )
    await AppleAuth.signOut()
    expect(AppleAuth.getCurrentCredential()).toBeNull()
  }
)

it.each(['android', 'web'] as const)(
  'rejects incomplete %s settings before consulting a provider',
  async (os) => {
    Platform.OS = os
    for (const unset of [{ clientId: '' }, { redirectUri: '' }, defaults]) {
      AppleAuth.configure({ ...service, ...unset })
      await expect(AppleAuth.request()).resolves.toStrictEqual({
        type: 'error',
        code: ECode.NotConfigured,
        message: expect.stringContaining('required on ' + os),
        cause: undefined,
      })
    }
    expect(getNative).not.toHaveBeenCalled()
    expect(web).not.toHaveBeenCalled()
  }
)

it.each(['ios', 'android'] as const)(
  'explains how to restore the missing %s module',
  async (os) => {
    Platform.OS = os
    AppleAuth.configure(service)
    getNative.mockReturnValue(null)
    await expect(AppleAuth.isAvailable()).resolves.toBe(false)
    await expect(AppleAuth.request()).resolves.toStrictEqual({
      type: 'error',
      code: ECode.NotAvailable,
      message: expect.stringMatching(/native module is not linked.*rebuild/i),
      cause: undefined,
    })
  }
)

it('reports unavailable if native availability throws, and never asks native on web', async () => {
  native.isAvailable.mockImplementation(() => {
    throw new Error('missing')
  })
  await expect(AppleAuth.isAvailable()).resolves.toBe(false)
  await expect(AppleAuth.request()).resolves.toMatchObject({
    code: ECode.NotAvailable,
    message: expect.stringContaining('not available'),
  })
  expect(native.signIn).not.toHaveBeenCalled()
  Platform.OS = 'web'
  getNative.mockClear()
  await expect(AppleAuth.isAvailable()).resolves.toBe(true)
  expect(getNative).not.toHaveBeenCalled()
})

it.each(['ios', 'android', 'web'] as const)(
  'preserves non-cancellation causes for both %s APIs',
  async (os) => {
    Platform.OS = os
    AppleAuth.configure(service)
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(ECode.Failed, ECode.InvalidResponse, ECode.Unknown),
        text,
        async (code, suffix) => {
          const message = 'Request failed ' + suffix.replace(/cancel/gi, '')
          const cause = Object.assign(new Error(message), { code })
          const provider = os === 'web' ? web : native.signIn
          provider.mockRejectedValue(cause)
          const response = await AppleAuth.request()
          expect(response).toMatchObject({ type: 'error', code, message })
          expect(response.type === 'error' && response.cause).toBe(cause)
          const thrown = await AppleAuth.signIn().catch((error) => error)
          expect(thrown).toMatchObject({ name: 'AppleAuthError', code, message })
          expect(thrown.cause).toBe(cause)
        }
      )
    )
  }
)

it.each(['ios', 'android'] as const)(
  'reports incomplete %s replies without replacing the last good credential',
  async (os) => {
    Platform.OS = os
    AppleAuth.configure(service)
    const previous = await AppleAuth.signIn()
    for (const reply of [null, undefined, {}, { identityToken: 0 }, { identityToken: '  ' }]) {
      native.signIn.mockResolvedValue(reply)
      await expect(AppleAuth.request()).resolves.toMatchObject({
        type: 'error',
        code: ECode.MissingIdentityToken,
      })
      await expect(AppleAuth.signIn()).rejects.toMatchObject({ code: ECode.MissingIdentityToken })
      expect(AppleAuth.getCurrentCredential()).toBe(previous)
    }
  }
)

it.each([ECode.Canceled, 'ERR_CANCELED', 1001, '1001'])(
  'maps %s to both cancellation forms without losing the previous credential',
  async (code) => {
    const previous = await AppleAuth.signIn()
    native.signIn.mockRejectedValue({ code })
    await expect(AppleAuth.request()).resolves.toEqual({ type: 'cancelled' })
    await expect(AppleAuth.signIn()).rejects.toMatchObject({
      code: ECode.Canceled,
      message: expect.stringMatching(/cancel/i),
    })
    expect(AppleAuth.getCurrentCredential()).toBe(previous)
  }
)

it('accepts exactly the iOS credential state names and their numeric strings', async () => {
  const states = ['revoked', 'authorized', 'notFound', 'transferred']
  for (const [index, state] of states.entries()) {
    for (const value of [String(index), state]) {
      native.getCredentialState.mockReturnValue(value)
      await expect(AppleAuth.getCredentialState('id')).resolves.toBe(state)
    }
  }
  await fc.assert(
    fc.asyncProperty(
      text.filter((value) => !states.includes(value) && !/^[0-3]$/.test(value)),
      async (value) => {
        native.getCredentialState.mockReturnValue(value)
        await expect(AppleAuth.getCredentialState('id')).resolves.toBe('unknown')
      }
    ),
    { examples: [['01'], ['4'], [''], ['toString']] }
  )
})

it('subscribes only to the iOS revocation event and tolerates older native modules', () => {
  const subscription = { remove: jest.fn() }
  const listener = jest.fn()
  native.addListener.mockReturnValue(subscription)
  expect(AppleAuth.addRevokeListener(listener)).toBe(subscription)
  expect(native.addListener).toHaveBeenCalledWith('credentialRevoked', listener)
  for (const addListener of [undefined, null, false]) {
    getNative.mockReturnValue(Object.assign({ ...native }, { addListener }))
    AppleAuth.addRevokeListener(listener).remove()
  }
})

it.each(['android', 'web'] as const)(
  'never consults the native %s listener or infers an account state from memory',
  async (os) => {
    Platform.OS = os
    AppleAuth.configure(service)
    await AppleAuth.signIn()
    getNative.mockClear()
    await fc.assert(
      fc.asyncProperty(text, fc.boolean(), async (user, clear) => {
        if (clear) {
          await AppleAuth.signOut()
        }
        AppleAuth.addRevokeListener(jest.fn()).remove()
        await expect(AppleAuth.getCredentialState(user)).resolves.toBe('unknown')
      }),
      { examples: [['user', false]] }
    )
    expect(getNative).not.toHaveBeenCalled()
    expect(native.addListener).not.toHaveBeenCalled()
    expect(native.getCredentialState).not.toHaveBeenCalled()
  }
)

it('uses disjoint random bytes for defaults and never generates a supplied option', async () => {
  const draw = jest.fn((out: Uint8Array) => {
    out.forEach((_, index) => {
      out[index] = index
    })

    return out
  })
  stubGlobal('crypto', { getRandomValues: draw })
  for (const nonce of ['given', undefined]) {
    for (const state of ['opaque', undefined]) {
      draw.mockClear()
      const result = await AppleAuth.signIn({ nonce, state })
      const bytes = (nonce ? 0 : 32) + (state ? 0 : 16)
      expect(draw).toHaveBeenCalledTimes(bytes ? 1 : 0)
      const source = Buffer.from(Array.from({ length: bytes }, (_, i) => i)).toString('hex')
      expect(draw.mock.calls[0]?.[0]?.length ?? 0).toBe(bytes)
      expect(result.nonce).toBe(nonce ?? source.slice(0, 64))
      expect(native.signIn).toHaveBeenLastCalledWith(
        expect.objectContaining({
          nonce: sha256Hex(result.nonce),
          state: state ?? source.slice(-32),
        })
      )
    }
  }
})

it('preserves opaque native rejections even when individual error fields cannot be read', async () => {
  for (const key of ['code', 'message', 'name']) {
    const cause = Object.defineProperty({}, key, {
      get() {
        throw new Error('missing bridge property')
      },
    })
    native.signIn.mockRejectedValue(cause)
    const result = await AppleAuth.request()
    expect(result).toMatchObject({ type: 'error', code: ECode.Unknown })
    expect(result.type === 'error' && result.cause).toBe(cause)
  }
})

it('clears the current credential without cancelling an already running request', async () => {
  const pending = Promise.withResolvers<typeof result>()
  native.signIn.mockReturnValueOnce(pending.promise)
  const first = AppleAuth.signIn()
  await AppleAuth.signOut()
  expect(AppleAuth.getCurrentCredential()).toBeNull()
  pending.resolve(result)
  const completed = await first
  expect(AppleAuth.getCurrentCredential()).toBe(completed)
})
