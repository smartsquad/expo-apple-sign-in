import { requireOptionalNativeModule } from 'expo'
import { Platform } from 'react-native'

import { AppleAuth } from '../apple-auth'
import { EAppleAuthErrorCode } from '../errors'
import { getNativeAppleModule } from '../native-module'
import { stubGlobal, service } from './mocks/runtime'

afterEach(() => {
  Platform.OS = 'ios'
})

it('prefers the SDK 58 host over the optional binding and never caches a missing module', () => {
  const host = { isAvailable: () => true }
  const optional = jest.mocked(requireOptionalNativeModule)
  for (const fallback of [null, { isAvailable: () => false }]) {
    for (const expo of [undefined, {}, { modules: {} }, { modules: { ExpoAppleSignIn: host } }]) {
      stubGlobal('expo', expo)
      optional.mockReset().mockReturnValue(fallback)

      const installed = expo?.modules?.ExpoAppleSignIn
      expect(getNativeAppleModule()).toBe(installed ?? fallback)
      expect(optional.mock.calls).toEqual(installed ? [] : [['ExpoAppleSignIn']])
    }
  }
})

it('reports inaccessible native bindings like an unlinked binary', async () => {
  const fail = (): never => {
    throw new Error('module registry unavailable')
  }
  for (const expo of [
    {
      get modules() {
        return fail()
      },
    },
    undefined,
  ]) {
    stubGlobal('expo', expo)
    jest.mocked(requireOptionalNativeModule).mockImplementation(fail)

    expect(getNativeAppleModule()).toBeNull()
    await expect(AppleAuth.isAvailable()).resolves.toBe(false)
    await expect(AppleAuth.request()).resolves.toMatchObject({
      type: 'error',
      code: EAppleAuthErrorCode.NotAvailable,
    })
    await expect(AppleAuth.getCredentialState('test')).resolves.toBe('unknown')
    AppleAuth.addRevokeListener(jest.fn()).remove()
  }
})

it('isolates each Metro path and defaults to popup mode with name and email', async () => {
  const native = require('../platform.native')
  const browser = require('../platform.web')
  expect(native.web).toBeNull()
  expect(native.getNativeAppleModule).toBe(getNativeAppleModule)
  expect(browser.getNativeAppleModule()).toBeNull()
  expect(browser.web.webSignIn).toBe(require('../web/apple-js').webSignIn)
  expect(AppleAuth.getConfig()).toEqual({})
  stubGlobal('document', {})
  stubGlobal('window', {})
  const signIn = jest.fn().mockResolvedValue({ authorization: { id_token: 'example' } })
  stubGlobal('AppleID', { auth: { init: jest.fn(), signIn } })

  Platform.OS = 'web'
  AppleAuth.configure(service)
  await expect(AppleAuth.signIn()).resolves.toMatchObject({ identityToken: 'example' })
  expect(signIn).toHaveBeenCalledWith(
    expect.objectContaining({ scope: 'name email', usePopup: true })
  )
})
