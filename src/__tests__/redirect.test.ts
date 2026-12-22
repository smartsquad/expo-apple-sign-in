import * as fc from 'fast-check'

import { EAppleAuthErrorCode as ECode } from '../errors'
import { sha256Hex } from '../nonce'
import { EWebRedirectStorage as EKeys, handleAppleWebRedirect } from '../server'
import { consumeWebRedirectResult, isWebAppleAvailable, webSignIn } from '../web/apple-js'
import { runBridge } from './mocks/bridge'
import { jwt, scopes, service, stubGlobal, text, webParams, expectedScope } from './mocks/runtime'

const store = new Map<string, string>()
const storage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => store.set(key, value),
  removeItem: (key: string) => store.delete(key),
}
const params = { ...webParams, mode: 'redirect' as const }
const { state, rawNonce } = params
const pending = JSON.stringify({ state, rawNonce })
const success = { state, id_token: jwt({ sub: 'apple-user' }) }

beforeEach(() => {
  store.clear()
  stubGlobal('sessionStorage', storage)
})

it.each(['auto', 'redirect'] as const)(
  'sends a form_post request in %s mode and keeps the raw nonce in this tab',
  async (mode) => {
    const page = new URL('https://app.example.com/account?x=1#h')
    const assign = jest.fn()
    stubGlobal('window', { location: Object.assign(page, { assign }) })
    stubGlobal('navigator', { userAgent: mode === 'auto' ? 'Android' : 'Windows' })

    await fc.assert(
      fc.asyncProperty(scopes, text, text, async (requested, nonce, opaque) => {
        const settled = jest.fn()
        assign.mockClear()
        webSignIn({ ...params, mode, scopes: requested, rawNonce: nonce, state: opaque }).then(
          settled,
          settled
        )
        await new Promise((resolve) => setImmediate(resolve))
        expect(settled).not.toHaveBeenCalled()
        expect(assign).toHaveBeenCalledTimes(1)
        const url = new URL(assign.mock.calls[0][0])
        expect(url.origin + url.pathname).toBe('https://appleid.apple.com/auth/authorize')
        const scope = expectedScope(requested)
        expect(Object.fromEntries(url.searchParams)).toEqual({
          client_id: service.clientId,
          redirect_uri: service.redirectUri,
          response_type: 'code id_token',
          response_mode: 'form_post',
          state: opaque,
          nonce: params.nonce,
          ...(scope ? { scope } : {}),
        })
        expect(JSON.parse(store.get(EKeys.pending)!)).toEqual({
          state: opaque,
          rawNonce: nonce,
          returnTo: '/account?x=1#h',
        })
      }),
      {
        examples: [
          [[], 'raw', state],
          [params.scopes, 'raw', state],
        ],
      }
    )
  }
)

it('does not consume pending state when no result exists or storage is unavailable', async () => {
  store.set(EKeys.pending, pending)
  expect(consumeWebRedirectResult()).toBeNull()
  expect(store.get(EKeys.pending)).toBe(pending)
  stubGlobal('sessionStorage', undefined)
  expect(consumeWebRedirectResult()).toBeNull()
  expect(isWebAppleAvailable()).toBe(false)
  for (const mode of ['redirect', 'popup'] as const) {
    await expect(webSignIn({ ...params, mode })).rejects.toMatchObject({
      code: ECode.NotAvailable,
      message: expect.stringContaining(mode === 'popup' ? 'browser document' : 'sessionStorage'),
    })
  }
})

function consume(posted: unknown, saved: string | null = pending) {
  store.set(EKeys.result, typeof posted === 'string' ? posted : JSON.stringify(posted))
  if (saved !== null) {
    store.set(EKeys.pending, saved)
  }
  const result = consumeWebRedirectResult()
  expect(store.size).toBe(0)
  expect(consumeWebRedirectResult()).toBeNull()

  return result
}

it('round-trips names and the original nonce only for the matching state', async () => {
  await fc.assert(
    fc.property(text, text, text, text, text, (opaque, nonce, firstName, lastName, email) => {
      const saved = JSON.stringify({ state: opaque, rawNonce: nonce })
      const user = JSON.stringify({ email, name: { firstName, lastName } })
      const posted = { ...success, state: opaque, user, code: 'code' }
      expect(consume(posted, saved)).toMatchObject({
        type: 'success',
        data: {
          identityToken: success.id_token,
          authorizationCode: 'code',
          nonce,
          state: opaque.trim() || null,
          user: {
            id: 'apple-user',
            email: email.trim() || null,
            givenName: firstName.trim() || null,
            familyName: lastName.trim() || null,
            middleName: null,
            namePrefix: null,
            nameSuffix: null,
            nickname: null,
          },
          realUserStatus: 'unknown',
        },
      })
      expect(consume({ ...posted, state: opaque + '!' }, saved)).toMatchObject({
        type: 'error',
        code: ECode.Failed,
        message: expect.stringMatching(/state.*match/),
      })
    })
  )
  expect(consume({ ...success, user: '{' })).toMatchObject({
    type: 'success',
    data: { authorizationCode: null, user: { givenName: null } },
  })
})

it.each(['user_cancelled_authorize', 'popup_closed_by_user', 'access_denied'])(
  'handles %s only after checking the pending state',
  (error) => {
    expect(consume({ ...success, error })).toEqual({ type: 'cancelled' })
    expect(consume({ state: 'wrong', error })).toMatchObject({
      type: 'error',
      code: ECode.Failed,
      message: expect.stringContaining('state'),
    })
  }
)

it('reports invalid, incomplete and unsuccessful returns as values', async () => {
  for (const error of ['', false, 1, {}]) {
    expect(consume({ ...success, code: 123, error })).toMatchObject({
      type: 'success',
      data: { authorizationCode: null },
    })
  }
  for (const bad of [null, '{', '[]', 'null', '{}', JSON.stringify({ state })]) {
    expect(consume(success, bad)).toMatchObject({
      type: 'error',
      code: ECode.Failed,
      message: expect.stringMatching(/no pending/),
    })
  }
  for (const bad of ['{', '[]', 'null']) {
    expect(consume(bad)).toMatchObject({
      type: 'error',
      code: ECode.Failed,
      message: expect.stringMatching(/could not read/),
    })
  }
  expect(consume({ state, error: 'invalid_request' })).toEqual({
    type: 'error',
    code: ECode.Unknown,
    message: 'Apple sign-in failed: invalid_request',
  })
  await fc.assert(
    fc.property(fc.constantFrom(null, undefined, 1, false, '', ' ', '\t'), (id_token) => {
      expect(consume({ state, id_token })).toMatchObject({
        type: 'error',
        code: ECode.MissingIdentityToken,
        message: expect.stringContaining('identity token'),
      })
    }),
    { examples: [[' ']] }
  )
})

function newTab(os = 'web') {
  let mod!: typeof import('../apple-auth') & typeof import('../adapters/supabase')
  jest.isolateModules(() => {
    require('react-native').Platform.OS = os
    mod = { ...require('../apple-auth'), ...require('../adapters/supabase') }
  })

  return mod
}

it('takes one redirect from the outgoing request through the POST and into Supabase', async () => {
  const assign = jest.fn()
  const page = new URL('/account?view=profile#details', service.redirectUri)
  stubGlobal('window', { location: Object.assign(page, { assign }) })
  stubGlobal('document', {})

  await fc.assert(
    fc.asyncProperty(text, text, text, async (nonce, suffix, firstName) => {
      const state = 'return+' + suffix
      const { AppleAuth } = newTab()
      AppleAuth.configure({ ...service, webMode: 'redirect' })
      assign.mockClear()
      const settled = jest.fn()
      AppleAuth.request({ nonce, state }).then(settled, settled)
      expect(assign).toHaveBeenCalledTimes(1)
      const { searchParams } = new URL(assign.mock.calls[0][0])
      expect(searchParams.get('nonce')).toBe(sha256Hex(nonce))
      expect(searchParams.get('state')).toBe(state)

      const body = new URLSearchParams({
        id_token: success.id_token,
        state: searchParams.get('state')!,
        user: JSON.stringify({ name: { firstName } }),
        code: 'code +&=',
      })
      const response = await handleAppleWebRedirect(
        new Request(searchParams.get('redirect_uri')!, { method: 'POST', body })
      )
      expect(response.ok).toBe(true)
      expect(runBridge(await response.text(), storage).destination).toBe(
        '/account?view=profile#details'
      )

      const returned = newTab()
      const signInWithIdToken = jest.fn().mockResolvedValue({ error: null })
      const client = { auth: { signInWithIdToken } }
      const { credential } = await returned.signInWithSupabase(client)
      expect(credential).toMatchObject({
        nonce,
        state: state.trim(),
        authorizationCode: 'code +&=',
        user: { id: 'apple-user', givenName: firstName.trim() || null },
      })
      expect(returned.AppleAuth.getCurrentCredential()).toBe(credential)
      expect(store.size).toBe(0)
      for (const tab of [returned, newTab()]) {
        await expect(tab.signInWithSupabase(client)).rejects.toMatchObject({
          code: ECode.NotConfigured,
        })
      }
      expect(settled).not.toHaveBeenCalled()
      expect(signInWithIdToken.mock.calls).toEqual([
        [{ provider: 'apple', token: success.id_token, nonce }],
      ])
    }),
    {
      numRuns: 24,
      examples: [
        ['n +&=', 'apple %?&', 'Zoë 🍎'],
        ['', '', ''],
      ],
    }
  )
})

it.each(['web', 'android', 'ios'])('reads the initial %s configuration before a change', (os) => {
  const { AppleAuth, getAuthSnapshot } = newTab(os)
  expect(getAuthSnapshot()).toEqual({ credential: null, isConfigured: os === 'ios' })
  AppleAuth.configure({ clientId: 'configured' })
  expect(AppleAuth.getConfig()).toEqual({ clientId: 'configured' })
})

it('does not load a redirect on native or before storage becomes available', () => {
  store.set(EKeys.result, JSON.stringify(success))
  store.set(EKeys.pending, pending)
  const native = newTab('ios')
  expect(native.AppleAuth.hasWebRedirectResult()).toBe(false)
  expect(native.claimWebRedirectReplay()).toBe(false)
  expect(native.AppleAuth.getCurrentCredential()).toBeNull()
  const { AppleAuth } = newTab()
  stubGlobal('sessionStorage', undefined)
  expect(AppleAuth.hasWebRedirectResult()).toBe(false)
  stubGlobal('sessionStorage', storage)
  expect(AppleAuth.hasWebRedirectResult()).toBe(true)
})

it('remembers a denied storage read without retrying it on every request', async () => {
  const { AppleAuth } = newTab()
  const getItem = jest.fn(() => {
    throw new Error('storage disabled')
  })
  stubGlobal('sessionStorage', { ...storage, getItem })
  expect(AppleAuth.hasWebRedirectResult()).toBe(false)
  await expect(AppleAuth.request()).resolves.toMatchObject({ code: ECode.NotConfigured })
  expect(getItem).toHaveBeenCalledTimes(1)
})

it('still signs in through a popup when the browser denies access to sessionStorage', async () => {
  const { AppleAuth } = newTab()
  const get = jest.fn(() => {
    throw new Error('storage disabled')
  })
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    get,
  })
  expect(AppleAuth.hasWebRedirectResult()).toBe(false)
  expect(get).toHaveBeenCalled()
  stubGlobal('document', {})
  stubGlobal('window', { location: new URL(service.redirectUri) })
  const signIn = jest.fn().mockResolvedValue({ authorization: { id_token: 'example' } })
  stubGlobal('AppleID', { auth: { init: jest.fn(), signIn } })
  AppleAuth.configure({ ...service, webMode: 'popup' })
  await expect(AppleAuth.request()).resolves.toMatchObject({ type: 'success' })
  expect(signIn).toHaveBeenCalledTimes(1)
  await expect(webSignIn(params)).rejects.toMatchObject({
    code: ECode.NotAvailable,
    message: expect.stringContaining('sessionStorage'),
  })
})

it('defaults to a popup on mobile when the app omits webMode', async () => {
  stubGlobal('window', { location: new URL(service.redirectUri) })
  stubGlobal('document', {})
  stubGlobal('navigator', { userAgent: 'iPhone' })
  const auth = {
    init: jest.fn(),
    signIn: jest.fn().mockResolvedValue({ authorization: { id_token: 'test' } }),
  }
  stubGlobal('AppleID', { auth })
  const { AppleAuth } = newTab()
  AppleAuth.configure(service)
  await expect(AppleAuth.request()).resolves.toMatchObject({ type: 'success' })
  expect(auth.init).toHaveBeenCalledWith(expect.objectContaining({ usePopup: true }))
  expect(auth.signIn).toHaveBeenCalledTimes(1)
})

// MARK: - Replay state transitions

const actions = ['peek', 'has', 'claim', 'current', 'request', 'signIn', 'signOut'] as const
type TAction = (typeof actions)[number]
const observations: TAction[] = ['peek', 'has', 'request', 'claim', 'request']
const prefixes: TAction[][] = [
  [],
  ['has'],
  ['claim'],
  ['request'],
  ['claim', 'request'],
  ['signOut'],
  ['claim', 'signOut'],
]

it.each([
  [success, 'success'],
  [{ state, error: 'access_denied' }, 'cancelled'],
  [{ state, id_token: ' ' }, ECode.MissingIdentityToken],
  [null, ECode.NotConfigured],
] as const)('checks every reachable replay transition for %j', async (posted, outcome) => {
  for (const prefix of prefixes) {
    for (const next of actions) {
      store.clear()
      if (posted) {
        store.set(EKeys.result, JSON.stringify(posted))
        store.set(EKeys.pending, pending)
      }
      const { AppleAuth: auth, claimWebRedirectReplay: claim, getAuthSnapshot } = newTab()
      let ready = Boolean(posted)
      let claimed = false
      let cached = false
      for (const action of [...prefix, next, ...observations]) {
        if (action !== 'peek' && ready && outcome === 'success') {
          cached = true
        }
        if (action === 'peek' || action === 'current') {
          const credential =
            action === 'peek' ? getAuthSnapshot().credential : auth.getCurrentCredential()
          expect(credential?.nonce).toBe(cached ? rawNonce : undefined)
        } else if (action === 'has') {
          expect(auth.hasWebRedirectResult()).toBe(ready && !claimed)
        } else if (action === 'claim') {
          expect(claim()).toBe(ready && !claimed)
          claimed = true
        } else if (action === 'signOut') {
          await auth.signOut()
          ready = false
          cached = false
        } else {
          const expected = ready ? outcome : ECode.NotConfigured
          if (action === 'request') {
            const result = await auth.request()
            expect(result.type === 'error' ? result.code : result.type).toBe(expected)
          } else if (expected === 'success') {
            await expect(auth.signIn()).resolves.toMatchObject({ nonce: rawNonce })
          } else {
            await expect(auth.signIn()).rejects.toMatchObject({
              code: expected === 'cancelled' ? ECode.Canceled : expected,
            })
          }
          ready = false
        }
        if (action !== 'peek') {
          expect(store.size).toBe(0)
        }
      }
    }
  }
})

it('discards an unread success on sign-out without announcing it to subscribers', async () => {
  store.set(EKeys.result, JSON.stringify(success))
  store.set(EKeys.pending, pending)
  const { AppleAuth, subscribeToAuth, getAuthSnapshot } = newTab()
  const snapshots: unknown[] = []
  const unsubscribe = subscribeToAuth(() => snapshots.push(getAuthSnapshot().credential))
  await AppleAuth.signOut()
  unsubscribe()
  expect(snapshots).toEqual([])
  expect(AppleAuth.hasWebRedirectResult()).toBe(false)
  expect(AppleAuth.getCurrentCredential()).toBeNull()
  expect(store.size).toBe(0)
})
