/**
 * @jest-environment @stryker-mutator/jest-runner/jest-env/jsdom
 * @jest-environment-options {"url":"https://app.example.com/account?next=home#section"}
 */

import * as fc from 'fast-check'

import { AppleAuthError, EAppleAuthErrorCode as ECode } from '../errors'
import {
  assertWebRedirectUri,
  isWebAppleAvailable,
  prefersWebRedirect,
  webSignIn,
} from '../web/apple-js'
import { scopes, service, stubGlobal, text, webParams, expectedScope } from './mocks/runtime'

const params = { ...webParams, mode: 'popup' as const }
const auth = { init: jest.fn(), signIn: jest.fn() }
const success = {
  authorization: { id_token: 'jwt', code: 'code', state: 'echo' },
  user: { email: 'ada@example.com', name: { firstName: 'Ada', lastName: 'Lovelace' } },
}
const scriptPath = '/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js'
const scriptUrl = 'https://appleid.cdn-apple.com' + scriptPath
const script = () => document.querySelector<HTMLScriptElement>('script[src="' + scriptUrl + '"]')

beforeEach(() => {
  jest.resetAllMocks()
  auth.signIn.mockResolvedValue(success)
  stubGlobal('AppleID', { auth })
})

afterEach(() => {
  script()?.remove()
})

it('requires both settings before loading the SDK', async () => {
  expect(isWebAppleAvailable()).toBe(true)
  for (const key of ['clientId', 'redirectUri']) {
    await expect(webSignIn({ ...params, [key]: undefined })).rejects.toMatchObject({
      code: ECode.NotConfigured,
      message: expect.stringContaining('clientId, redirectUri'),
    })
  }
  expect(auth.init).not.toHaveBeenCalled()
})

it('validates the URL before opening a popup and accepts a returning user without a name', async () => {
  for (const redirectUri of ['/callback', 'https://other.example.com/callback']) {
    await expect(webSignIn({ ...params, redirectUri })).rejects.toMatchObject({
      code: ECode.NotConfigured,
      message: expect.stringMatching(/HTTPS|origin/),
    })
  }
  expect(auth.init).not.toHaveBeenCalled()
  auth.signIn.mockResolvedValue({
    authorization: { id_token: 'token' },
    user: { email: 'return@example.com' },
  })
  await expect(webSignIn(params)).resolves.toMatchObject({
    email: 'return@example.com',
    givenName: null,
    familyName: null,
    state: params.state,
  })
})

it('preserves the configured URL, forwards the hash, and keeps the first occurrence of each Apple scope', async () => {
  await fc.assert(
    fc.asyncProperty(scopes, text, async (requested, query) => {
      const redirectUri = service.redirectUri + '?' + new URLSearchParams({ query })
      const result = await webSignIn({ ...params, scopes: requested, redirectUri })
      const config = {
        clientId: service.clientId,
        redirectURI: redirectUri,
        scope: expectedScope(requested),
        state: params.state,
        nonce: params.nonce,
        usePopup: true,
      }
      expect(auth.init).toHaveBeenLastCalledWith(config)
      expect(auth.signIn).toHaveBeenLastCalledWith(config)
      expect(result).toEqual({
        identityToken: 'jwt',
        authorizationCode: 'code',
        state: 'echo',
        user: null,
        email: 'ada@example.com',
        givenName: 'Ada',
        familyName: 'Lovelace',
        realUserStatus: 'unknown',
      })
    }),
    {
      examples: [
        [params.scopes, 'next=/account'],
        [[], ''],
      ],
    }
  )
  expect(script()).toBeNull()
})

it('rejects invalid URLs and reports only the actual origins on mismatches', async () => {
  for (const url of ['/callback', 'http://app.example.com/callback']) {
    expect(() => assertWebRedirectUri(url)).toThrow(
      expect.objectContaining({ code: ECode.NotConfigured })
    )
  }
  await fc.assert(
    fc.property(fc.domain(), fc.integer({ min: 1024, max: 65535 }), (host, port) => {
      const target = new URL('https://' + host + ':' + port + '/callback')
      expect(() => assertWebRedirectUri(target.href)).toThrow(
        expect.objectContaining({
          code: ECode.NotConfigured,
          message: expect.stringContaining('(' + target.origin + ')'),
        })
      )
      expect(() => assertWebRedirectUri(target.href)).toThrow('(' + location.origin + ')')
    })
  )
  expect(() => assertWebRedirectUri('https://example.com/callback')).toThrow(/origin/)
  expect(() => assertWebRedirectUri('https://app.example.com:443/callback')).not.toThrow()
})

it.each([
  ['popup_closed_by_user', ECode.Canceled],
  ['user_cancelled_authorize', ECode.Canceled],
  ['popup closed by user', ECode.Canceled],
  ['popup_blocked_by_browser', ECode.Failed],
  ['invalid_request', ECode.Unknown],
  ['boom', ECode.Unknown],
])('maps %s in both Apple rejection formats and keeps the original cause', async (reason, code) => {
  for (const cause of [new Error(reason), { error: reason }]) {
    auth.signIn.mockRejectedValueOnce(cause)
    const error = await webSignIn(params).catch((value) => value)
    expect(error).toMatchObject({ name: 'AppleAuthError', code })
    expect(error.cause).toBe(cause)
    if (code === ECode.Unknown) {
      expect(error.message).toContain(reason)
    } else if (code === ECode.Failed) {
      expect(error.message).toMatch(/blocked.*popup/i)
    } else {
      expect(error.message).toBe('The user canceled Apple sign-in.')
    }
  }
})

it('recognizes cancellation markers inside arbitrary Apple rejection messages', async () => {
  await fc.assert(
    fc.asyncProperty(text, fc.constantFrom('cANCEL', 'CLOSED'), text, async (a, marker, b) => {
      auth.signIn.mockRejectedValueOnce({ error: a + marker + b })
      await expect(webSignIn(params)).rejects.toMatchObject({ code: ECode.Canceled })
    })
  )
})

it('preserves existing Apple errors and attaches unclassified rejections as the cause', async () => {
  const typed = new AppleAuthError(ECode.Failed, 'failed')
  auth.init.mockImplementationOnce(() => {
    throw typed
  })
  await expect(webSignIn(params)).rejects.toBe(typed)
  for (const cause of [null, false, {}, { error: 5 }]) {
    auth.signIn.mockRejectedValueOnce(cause)
    await expect(webSignIn(params)).rejects.toMatchObject({
      code: ECode.Unknown,
      message: 'Apple sign-in failed.',
      cause,
    })
  }
})

it('keeps the original popup rejection even when its fields cannot be read', async () => {
  for (const cause of [
    Object.defineProperty({}, 'error', {
      get() {
        throw new Error('unreadable')
      },
    }),
    Object.defineProperty(new Error(), 'message', {
      get() {
        throw new Error('unreadable')
      },
    }),
    new Proxy(
      {},
      {
        getPrototypeOf() {
          throw new Error('unreadable')
        },
      }
    ),
  ]) {
    auth.signIn.mockRejectedValueOnce(cause)
    const failure = await webSignIn(params).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(AppleAuthError)
    expect((failure as AppleAuthError).code).toBe(ECode.Unknown)
    expect((failure as AppleAuthError).message).toBe('Apple sign-in failed.')
    expect((failure as AppleAuthError).cause).toBe(cause)
  }
})

it('reports a missing token for empty popup results and incomplete authorizations', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom(
        undefined,
        null,
        {},
        { authorization: null },
        { authorization: { code: 'code' } },
        ...[null, '', '  ', 42, true, []].map((id_token) => ({ authorization: { id_token } }))
      ),
      async (result) => {
        auth.signIn.mockResolvedValueOnce(result)
        await expect(webSignIn(params)).rejects.toMatchObject({
          code: ECode.MissingIdentityToken,
          message: expect.stringContaining('identity token'),
        })
      }
    ),
    { examples: [[null], [undefined], [{ authorization: { code: 'only-code' } }]] }
  )
})

it('waits for a preloaded script from the previous Apple host without adding a second script', async () => {
  stubGlobal('AppleID', undefined)
  const existing = document.createElement('script')
  existing.src = 'https://appleid.apple.com' + scriptPath
  document.head.appendChild(existing)
  try {
    const append = jest.spyOn(document.head, 'appendChild')
    const waiting = webSignIn(params)
    expect(append).not.toHaveBeenCalled()
    expect(existing.src).toBe('https://appleid.apple.com' + scriptPath)
    expect(document.scripts).toHaveLength(1)
    stubGlobal('AppleID', { auth })
    existing.dispatchEvent(new Event('load'))
    await expect(waiting).resolves.toMatchObject({ identityToken: 'jwt' })
  } finally {
    existing.remove()
  }
})

it.each([true, false])(
  'shares one script between waiters and retries after each failure (preloaded %s)',
  async (preloaded) => {
    stubGlobal('AppleID', undefined)
    if (preloaded) {
      const existing = document.createElement('script')
      existing.src = scriptUrl
      document.head.appendChild(existing)
    }
    for (const event of ['error', 'load']) {
      const waiting = Promise.allSettled(Array.from({ length: 3 }, () => webSignIn(params)))
      const tag = script()!
      expect(document.scripts).toHaveLength(1)
      const remove = jest.spyOn(tag, 'remove')
      tag.dispatchEvent(new Event(event))
      tag.dispatchEvent(new Event(event))
      const failures = await waiting
      expect(remove).toHaveBeenCalledTimes(1)
      const message =
        event === 'load' ? 'Apple JS SDK did not initialize.' : 'Failed to load the Apple JS SDK.'
      for (const failure of failures) {
        expect(failure).toMatchObject({
          status: 'rejected',
          reason: { code: ECode.NotAvailable, message },
        })
      }
      expect(script()).toBeNull()
    }
    const retry = webSignIn(params)
    expect(script()?.async).toBe(true)
    stubGlobal('AppleID', { auth })
    script()?.dispatchEvent(new Event('load'))
    await expect(retry).resolves.toMatchObject({ identityToken: 'jwt' })
  }
)

it.each([
  ['Android', 5, true],
  ['iPhone', 5, true],
  ['iPad', 5, true],
  ['iPod', 1, true],
  ['Macintosh', 2, true],
  ['Macintosh', 1, false],
  ['Windows', 5, false],
  ['', 0, false],
] as const)('chooses auto mode for %s with %i touch points', (device, touches, expected) => {
  expect(prefersWebRedirect('Mozilla/5.0 (' + device + ')', touches)).toBe(expected)
})

it('keeps explicit popup mode on mobile and auto popup mode on desktop', async () => {
  stubGlobal('navigator', { userAgent: 'Android' })

  expect(prefersWebRedirect()).toBe(true)
  await webSignIn(params)

  stubGlobal('navigator', { userAgent: 'Macintosh', maxTouchPoints: 5 })
  expect(prefersWebRedirect()).toBe(true)
  stubGlobal('navigator', undefined)

  expect(prefersWebRedirect()).toBe(false)

  await webSignIn({ ...params, mode: 'auto' })
  expect(auth.signIn).toHaveBeenCalledTimes(2)
})
