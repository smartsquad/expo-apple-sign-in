/** @jest-environment @stryker-mutator/jest-runner/jest-env/jsdom */

import { readFileSync } from 'node:fs'
import { act, StrictMode, type ComponentType, type ReactNode } from 'react'
import { Platform } from 'react-native'

import { AppleAuth } from '../apple-auth'
import { EAppleAuthErrorCode as ECode } from '../errors'
import { EWebRedirectStorage as EKeys } from '../server'
import { guideExample, runExample } from './mocks/documentation'
import {
  button,
  container,
  current,
  native,
  pressButton,
  Probe,
  remove,
  render,
} from './mocks/render'

function providerExample(
  provider: string,
  imports: Record<string, unknown>,
  file = 'AppleSignIn',
  component = 'AppleSignIn'
) {
  return guideExample<Record<string, ComponentType>>(
    'providers/' + provider,
    'components/' + file + '.tsx',
    {
      'expo-apple-sign-in': require('../index'),
      'react-native': { View: 'div', Text: 'span', ActivityIndicator: 'progress' },
      ...imports,
    }
  )[component]
}

it('clears the example profile and cached credential when Apple revokes access', async () => {
  const Text = ({ children }: { children: ReactNode }) => <span>{children}</span>
  const { default: App } = runExample<{ default: ComponentType }>(
    readFileSync('example/App.tsx', 'utf8'),
    'App.tsx',
    {
      'expo-apple-sign-in': require('../index'),
      'expo/virtual/env': { env: {} },
      'expo-status-bar': { StatusBar: () => null },
      'react-native': { ...require('react-native'), View: 'div', Text },
    },
    { process: { env: {} } }
  )
  native.signIn
    .mockRejectedValueOnce({ code: ECode.Canceled })
    .mockResolvedValueOnce({ identityToken: 'sample', user: 'returning' })
  await render(<App />)
  expect(container.textContent).toContain('available: yes')
  await pressButton()
  expect(container.textContent).toContain('Canceled')
  expect(button().disabled).toBe(false)
  await pressButton()
  expect(container.textContent).toContain('user: returning\nemail: none\ntoken: 6 characters')
  expect(container.textContent).not.toContain('sample')
  expect(AppleAuth.getCurrentCredential()?.user.id).toBe('returning')
  await act(async () => native.addListener.mock.calls[0][1]())
  expect(container.textContent).toContain('Apple revoked the credential')
  expect(container.textContent).not.toContain('returning')
  expect(AppleAuth.getCurrentCredential()).toBeNull()
  await render(null)
  expect(remove).toHaveBeenCalledTimes(1)
})

it('waits for both Clerk resources before the documented button handles a redirect exactly once', async () => {
  Platform.OS = 'web'
  sessionStorage.setItem(EKeys.pending, JSON.stringify({ rawNonce: 'raw', state: 'state' }))
  sessionStorage.setItem(EKeys.result, JSON.stringify({ state: 'state', id_token: 'token' }))
  const signIn = jest.spyOn(AppleAuth, 'signIn')
  const create = jest.fn().mockResolvedValue({})
  const setActive = jest.fn()
  const returning = { isLoaded: false, signIn: { create: jest.fn() }, setActive }
  const signup = { isLoaded: false, signUp: { create, createdSessionId: 'session' } }
  const Guide = providerExample('clerk', {
    '@clerk/expo/legacy': { useSignIn: () => returning, useSignUp: () => signup },
  })
  for (const [first, second] of [
    [false, false],
    [true, false],
    [false, true],
  ]) {
    returning.isLoaded = first
    signup.isLoaded = second
    await render(
      <StrictMode>
        <Guide />
      </StrictMode>
    )
    expect(AppleAuth.hasWebRedirectResult()).toBe(true)
    expect(signIn).not.toHaveBeenCalled()
  }
  returning.isLoaded = true
  signup.isLoaded = true
  await render(
    <StrictMode>
      <Guide />
      <Probe />
    </StrictMode>
  )
  expect(signIn).toHaveBeenCalledTimes(1)
  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({ strategy: 'oauth_token_apple', token: 'token' })
  )
  expect(setActive.mock.calls).toEqual([[{ session: 'session' }]])
  expect(current.credential).toBe(AppleAuth.getCurrentCredential())
  expect(current.credential?.nonce).toBe('raw')
  expect(AppleAuth.hasWebRedirectResult()).toBe(false)
  await render(null)
  await render(<Guide />)
  expect(create).toHaveBeenCalledTimes(1)
})

it.each(['existing', null])(
  'uses only the transferred Clerk session (%s) for a returning user',
  async (session) => {
    const create = jest.fn()
    const setActive = jest.fn()
    const signUp = {
      create: jest.fn(),
      createdSessionId: 'stale',
      verifications: { externalAccount: { status: 'transferable' } },
    }
    const Guide = providerExample('clerk', {
      '@clerk/expo/legacy': {
        useSignIn: () => ({
          isLoaded: true,
          signIn: { create, createdSessionId: session },
          setActive,
        }),
        useSignUp: () => ({ isLoaded: true, signUp }),
      },
    })
    native.signIn
      .mockResolvedValueOnce({ identityToken: 'returning' })
      .mockRejectedValueOnce({ code: ECode.Canceled })
    await render(<Guide />)
    await pressButton()
    expect(signUp.create).toHaveBeenCalledWith({
      strategy: 'oauth_token_apple',
      token: 'returning',
    })
    expect(create.mock.calls).toEqual([[{ transfer: true }]])
    expect(setActive.mock.calls).toEqual(session ? [[{ session }]] : [])
    expect(container.textContent).toBe(session ? '' : 'Clerk did not create a session.')
    await pressButton()
    expect(button().disabled).toBe(false)
    expect(container.textContent).toBe('')
    expect(signUp.create).toHaveBeenCalledTimes(1)
  }
)

it('checks the Supabase response before saving first-approval names in the guide', async () => {
  const request = Promise.withResolvers<{ error: Error }>()
  const signInWithIdToken = jest
    .fn()
    .mockReturnValueOnce(request.promise)
    .mockResolvedValue({ error: null })
  const updateUser = jest.fn().mockResolvedValue({ error: new Error('profile failed') })
  const Guide = providerExample('supabase', {
    '../lib/supabase': { supabase: { auth: { signInWithIdToken, updateUser } } },
  })
  native.signIn
    .mockResolvedValueOnce({ identityToken: 'id', givenName: 'Ada' })
    .mockResolvedValueOnce({ identityToken: 'id', givenName: 'Ada', familyName: 'Lee' })
    .mockResolvedValueOnce({ identityToken: 'id' })
  await render(<Guide />)
  await act(async () => {
    button().onPress!({} as never)
  })
  expect(button().disabled).toBe(true)
  expect(signInWithIdToken).toHaveBeenCalledWith({
    provider: 'apple',
    token: 'id',
    nonce: AppleAuth.getCurrentCredential()?.nonce,
  })
  await act(async () => request.resolve({ error: new Error('token rejected') }))
  expect(container.textContent).toBe('token rejected')
  expect(button().disabled).toBe(false)
  expect(updateUser).not.toHaveBeenCalled()
  await pressButton()
  expect(updateUser).toHaveBeenCalledWith({
    data: { full_name: 'Ada Lee', given_name: 'Ada', family_name: 'Lee' },
  })
  expect(container.textContent).toContain('signed in')
  await pressButton()
  expect(updateUser).toHaveBeenCalledTimes(1)
  expect(container.textContent).toBe('')
})

it('sends the credential to Supabase once when using the manual onSuccess guide', async () => {
  const signInWithIdToken = jest.fn().mockResolvedValue({ error: new Error('provider failed') })
  const Guide = providerExample(
    'supabase',
    {
      '../lib/supabase': { supabase: { auth: { signInWithIdToken } } },
    },
    'AppleSignInManual',
    'AppleSignInManual'
  )
  native.signIn
    .mockResolvedValueOnce({ identityToken: 'id' })
    .mockRejectedValueOnce({ code: ECode.Canceled })
  await render(<Guide />)
  await pressButton()
  expect(native.signIn).toHaveBeenCalledTimes(1)
  expect(signInWithIdToken.mock.calls).toEqual([
    [
      {
        provider: 'apple',
        token: 'id',
        nonce: AppleAuth.getCurrentCredential()?.nonce,
      },
    ],
  ])
  expect(container.textContent).toBe('provider failed')
  expect(button().disabled).toBe(false)
  await pressButton()
  expect(signInWithIdToken).toHaveBeenCalledTimes(1)
})

it.each(['web', 'native'])(
  'passes the raw nonce through the %s Firebase guide, showing provider failures and clearing cancellation',
  async (platform) => {
    const app = {}
    const signInWithCredential = jest.fn().mockRejectedValue(new Error('Firebase unavailable'))
    const Guide = providerExample(
      'firebase',
      {
        '@react-native-firebase/auth': {
          getAuth: () => app,
          AppleAuthProvider: {
            credential: (idToken: string, rawNonce: string) => ({
              providerId: 'apple.com',
              idToken,
              rawNonce,
            }),
          },
          signInWithCredential,
        },
        '../lib/firebase': { app },
        'firebase/auth': {
          getAuth: jest.fn().mockReturnValue(app),
          OAuthProvider: jest.fn((providerId) => ({
            credential: (values: object) => ({ providerId, ...values }),
          })),
          signInWithCredential,
        },
      },
      platform === 'native' ? 'AppleSignInNative' : 'AppleSignIn'
    )
    native.signIn
      .mockResolvedValueOnce({ identityToken: 'id' })
      .mockRejectedValue({ code: ECode.Canceled })
    await render(<Guide />)
    await pressButton()
    expect(signInWithCredential).toHaveBeenCalledWith(app, {
      providerId: 'apple.com',
      idToken: 'id',
      rawNonce: AppleAuth.getCurrentCredential()?.nonce,
    })
    expect(container.textContent).toBe('Firebase unavailable')
    expect(button().disabled).toBe(false)
    await pressButton()
    expect(signInWithCredential).toHaveBeenCalledTimes(1)
    expect(container.textContent).toBe('')
  }
)
