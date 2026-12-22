import * as fc from 'fast-check'

import { signInWithClerk } from '../adapters/clerk'
import { signInWithFirebase, toFirebaseAppleCredential } from '../adapters/firebase'
import { signInWithSupabase } from '../adapters/supabase'
import { AppleAuth } from '../apple-auth'
import { toAppleCredential } from '../credential'
import { AppleAuthError, EAppleAuthErrorCode } from '../errors'
import { scopes, text } from './mocks/runtime'

jest.mock('../apple-auth', () => ({ AppleAuth: { signIn: jest.fn() } }))

const signIn = jest.mocked(AppleAuth.signIn)
const name = fc.option(text)
const credentials = fc
  .record({ givenName: name, familyName: name, token: text, nonce: text })
  .map(({ givenName, familyName, token, nonce }) =>
    toAppleCredential({ identityToken: 'id.' + token, givenName, familyName }, nonce)
  )

it('forwards options and sends the raw nonce and identity token to each provider in its own format', async () => {
  await fc.assert(
    fc.asyncProperty(
      credentials,
      scopes,
      text,
      fc.jsonValue(),
      async (credential, requested, state, data) => {
        signIn.mockReset().mockResolvedValue(credential)
        const options = { nonce: credential.nonce, scopes: requested, state }
        const exchange = jest.fn().mockResolvedValue(data)
        const { identityToken: token, nonce } = credential
        const firebase = { providerId: 'apple.com', token, rawNonce: nonce }
        expect(toFirebaseAppleCredential(credential)).toEqual(firebase)
        await expect(signInWithFirebase(exchange, options)).resolves.toEqual({ credential, data })
        await expect(
          signInWithSupabase({ auth: { signInWithIdToken: exchange } }, options)
        ).resolves.toEqual({ credential, data })
        expect(exchange.mock.calls).toEqual([[firebase], [{ provider: 'apple', token, nonce }]])
        expect(signIn.mock.calls).toEqual([[options], [options]])
      }
    )
  )
})

it.each(['signup', 'transfer', 'fallback', 'restricted'])(
  'handles Clerk %s and activates only the session created by that branch',
  async (flow) => {
    await fc.assert(
      fc.asyncProperty(
        credentials,
        fc.option(text),
        fc.boolean(),
        async (credential, session, activate) => {
          signIn.mockResolvedValue(credential)
          const denied = new Error('sign-up failed')
          const setActive = jest.fn()
          const signUp = {
            create: jest.fn(),
            createdSessionId: flow === 'signup' ? session : 'unused',
            verifications: {
              externalAccount: { status: flow === 'transfer' ? 'transferable' : null },
            },
          }
          const returning = {
            create: jest.fn(async () => {
              returning.createdSessionId = session
            }),
            createdSessionId: null as string | null,
            firstFactorVerification: { status: flow === 'restricted' ? 'transferable' : null },
          }
          if (flow === 'fallback' || flow === 'restricted') {
            signUp.create.mockRejectedValue(denied)
          }
          const options = { nonce: credential.nonce }
          const result = signInWithClerk(
            { signUp, signIn: returning, setActive: activate ? setActive : undefined },
            options
          )
          if (flow === 'restricted') {
            await expect(result).rejects.toBe(denied)
          } else {
            await expect(result).resolves.toEqual({ credential, createdSessionId: session })
          }
          const token = { strategy: 'oauth_token_apple', token: credential.identityToken }
          expect(signIn).toHaveBeenLastCalledWith(options)
          expect(signUp.create.mock.calls).toEqual([
            [
              {
                ...token,
                firstName: credential.user.givenName ?? undefined,
                lastName: credential.user.familyName ?? undefined,
              },
            ],
          ])
          expect(returning.create.mock.calls).toEqual(
            flow === 'signup' ? [] : [[flow === 'transfer' ? { transfer: true } : token]]
          )
          expect(setActive.mock.calls).toEqual(
            activate && session && flow !== 'restricted' ? [[{ session }]] : []
          )
        }
      ),
      {
        numRuns: 30,
        examples: [[toAppleCredential({ identityToken: 'token' }, 'raw'), null, true]],
      }
    )
  }
)

it('checks the Clerk activation model across all 128 combinations of branch and session flags', async () => {
  signIn.mockResolvedValue(toAppleCredential({ identityToken: 'token' }, 'raw'))
  for (let mask = 0; mask < 128; mask++) {
    const [signedUp, transfer, signedIn, restricted, enabled, newId, oldId] = Array.from(
      { length: 7 },
      (_, bit) => Boolean(mask & (1 << bit))
    )
    const denied = new Error('registration denied')
    const failed = new Error('sign-in failed')
    const signUp = {
      create: signedUp ? jest.fn() : jest.fn().mockRejectedValue(denied),
      verifications: { externalAccount: { status: transfer ? 'transferable' : null } },
      createdSessionId: newId ? 'new' : null,
    }
    const returning = {
      create: signedIn ? jest.fn() : jest.fn().mockRejectedValue(failed),
      firstFactorVerification: { status: restricted ? 'transferable' : null },
      createdSessionId: oldId ? 'existing' : null,
    }
    const setActive = jest.fn()
    const result = signInWithClerk({
      signUp,
      signIn: returning,
      setActive: enabled ? setActive : undefined,
    })
    const newAccount = signedUp && !transfer
    const existing = signedIn && ((signedUp && transfer) || (!signedUp && !restricted))
    const session = newAccount && newId ? 'new' : existing && oldId ? 'existing' : null
    if (newAccount || existing) {
      await expect(result).resolves.toMatchObject({ createdSessionId: session })
    } else {
      await expect(result).rejects.toBe(signedIn ? denied : failed)
    }
    expect(returning.create).toHaveBeenCalledTimes(newAccount ? 0 : 1)
    expect(setActive.mock.calls).toEqual(enabled && session ? [[{ session }]] : [])
  }
})

function allProviders(exchange: jest.Mock) {
  return [
    signInWithFirebase(exchange),
    signInWithSupabase({ auth: { signInWithIdToken: exchange } }),
    signInWithClerk({
      signUp: { create: exchange },
      signIn: { create: exchange },
      setActive: exchange,
    }),
  ]
}

it('never calls a provider when Apple returns no usable token or rejects the request', async () => {
  const exchange = jest.fn()
  for (const identityToken of [undefined, null, '', ' ', '\n\t']) {
    const credential = toAppleCredential({ identityToken: 'id' }, 'n')
    Reflect.set(credential, 'identityToken', identityToken)
    signIn.mockResolvedValue(credential)
    const providers = ['Firebase', 'Supabase', 'Clerk']
    await Promise.all(
      allProviders(exchange).map((request, index) =>
        expect(request).rejects.toMatchObject({
          code: EAppleAuthErrorCode.MissingIdentityToken,
          message: expect.stringContaining(providers[index]),
        })
      )
    )
  }
  for (const code of Object.values(EAppleAuthErrorCode)) {
    const cause = new AppleAuthError(code, 'Apple rejected the request')
    signIn.mockRejectedValue(cause)
    await Promise.all(allProviders(exchange).map((request) => expect(request).rejects.toBe(cause)))
  }
  expect(exchange).not.toHaveBeenCalled()
})

it.each([null, undefined])('accepts absent Clerk verification details (%s)', async (missing) => {
  signIn.mockResolvedValue(toAppleCredential({ identityToken: 'token' }, 'raw'))
  const signUp = {
    create: jest.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('restricted')),
    verifications: { externalAccount: missing },
    createdSessionId: 'new',
  }
  const returning = { create: jest.fn(), firstFactorVerification: missing, createdSessionId: 'old' }
  const setActive = jest.fn()
  const params = { signUp, signIn: returning, setActive }
  await expect(signInWithClerk(params)).resolves.toMatchObject({ createdSessionId: 'new' })
  expect(returning.create).not.toHaveBeenCalled()
  await expect(signInWithClerk(params)).resolves.toMatchObject({ createdSessionId: 'old' })
  expect(returning.create.mock.calls).toEqual([[{ strategy: 'oauth_token_apple', token: 'token' }]])
  expect(setActive.mock.calls).toEqual([[{ session: 'new' }], [{ session: 'old' }]])
})

it('preserves provider rejections and a resolved Supabase error without retrying Apple', async () => {
  await fc.assert(
    fc.asyncProperty(credentials, text, async (credential, message) => {
      signIn.mockReset().mockResolvedValue(credential)
      const error = new Error(message)
      const result = { data: { session: null, user: null }, error }
      const exchange = jest.fn().mockResolvedValueOnce(result).mockRejectedValue(error)
      const client = { auth: { signInWithIdToken: exchange } }
      expect((await signInWithSupabase(client)).data).toBe(result)
      await expect(signInWithSupabase(client)).rejects.toBe(error)
      await expect(signInWithFirebase(exchange)).rejects.toBe(error)
      expect(exchange).toHaveBeenCalledTimes(3)
      expect(signIn).toHaveBeenCalledTimes(3)
    })
  )
})

it.each(['transfer', 'fallback', 'activation'])(
  'propagates the error from a failed Clerk %s without using an earlier session',
  async (step) => {
    await fc.assert(
      fc.asyncProperty(credentials, text, async (credential, message) => {
        signIn.mockReset().mockResolvedValue(credential)
        const error = new Error(message)
        const create = jest.fn()
        if (step === 'fallback') {
          create.mockRejectedValue(new Error('Sign-up unavailable'))
        }
        const signUp = {
          create,
          createdSessionId: 'new',
          verifications: {
            externalAccount: { status: step === 'transfer' ? 'transferable' : null },
          },
        }
        const returning = { create: jest.fn().mockRejectedValue(error), createdSessionId: 'old' }
        const setActive = jest.fn().mockRejectedValue(error)
        await expect(signInWithClerk({ signUp, signIn: returning, setActive })).rejects.toBe(error)
        expect(setActive.mock.calls).toEqual(step === 'activation' ? [[{ session: 'new' }]] : [])
        expect(returning.create).toHaveBeenCalledTimes(step === 'activation' ? 0 : 1)
        expect(create).toHaveBeenCalledTimes(1)
        expect(signIn).toHaveBeenCalledTimes(1)
      }),
      { numRuns: 30 }
    )
  }
)
