/** @jest-environment @stryker-mutator/jest-runner/jest-env/jsdom */

import * as fc from 'fast-check'
import { act, StrictMode, useLayoutEffect } from 'react'
import { Platform } from 'react-native'

import * as auth from '../apple-auth'
import { AppleButton } from '../apple-button'
import { EAppleAuthErrorCode as ECode } from '../errors'
import type { TUseAppleAuthResult } from '../types'
import { useAppleAuth } from '../use-apple-auth'
import { button, current, native, pressButton, Probe, remove, render } from './mocks/render'
import { scopes, service, text } from './mocks/runtime'

const { AppleAuth } = auth

it('applies each hook setting independently and leaves unconfigured mounts alone', async () => {
  const configure = jest.spyOn(AppleAuth, 'configure')
  await render(<Probe />)
  expect(configure).not.toHaveBeenCalled()
  for (const setting of [
    { clientId: service.clientId },
    { redirectUri: service.redirectUri },
    { webMode: 'auto' as const },
    { scopes: [] },
  ]) {
    await render(<Probe {...setting} />)
    expect(configure).toHaveBeenCalledTimes(1)
    expect(AppleAuth.getConfig()).toMatchObject(setting)
    configure.mockClear()
    await render(<Probe />)
    expect(configure).not.toHaveBeenCalled()
  }
})

it('waits for availability and uses the current cancellation policy on a retry', async () => {
  const availability = Promise.withResolvers<boolean>()
  jest.spyOn(AppleAuth, 'isAvailable').mockReturnValue(availability.promise)
  native.signIn.mockRejectedValue({ code: ECode.Canceled })
  await render(<Probe treatCancelAsError />)
  expect(current.isAvailable).toBe(false)
  await act(async () => availability.resolve(true))
  expect(current.isAvailable).toBe(true)
  await act(async () => {
    await expect(current.signIn()).rejects.toMatchObject({ code: ECode.Canceled })
  })
  expect(current.error?.code).toBe(ECode.Canceled)
  await render(<Probe />)
  await act(async () => {
    await expect(current.signIn()).resolves.toBeNull()
  })
  expect(current.error).toBeNull()
})

it('configures scopes by value, preserves omitted settings, and follows external configuration', async () => {
  Platform.OS = 'android'
  AppleAuth.configure({ ...service, clientId: '' })
  const configure = jest.spyOn(AppleAuth, 'configure')
  await fc.assert(
    fc.asyncProperty(scopes, async (values) => {
      await render(<Probe scopes={values} />)
      const count = configure.mock.calls.length
      await render(<Probe scopes={[...values]} />)
      expect(configure).toHaveBeenCalledTimes(count)
      expect(AppleAuth.getConfig()).toMatchObject({
        scopes: values,
        redirectUri: service.redirectUri,
      })
    }),
    { numRuns: 25, examples: [[[]]] }
  )
  expect(current.isAvailable).toBe(true)
  expect(current.isConfigured).toBe(false)
  await act(async () => AppleAuth.configure(service))
  expect(current.isConfigured).toBe(true)
  expect(native.addListener).not.toHaveBeenCalled()
})

it('forwards call options, follows revocation, and unsubscribes on unmount', async () => {
  await render(<Probe />)
  const signIn = jest.spyOn(AppleAuth, 'signIn')
  native.signIn.mockResolvedValue({ identityToken: 'token' })
  await fc.assert(
    fc.asyncProperty(scopes, text, text, async (requested, nonce, state) => {
      const options = { scopes: requested, nonce, state }
      await act(async () => {
        await current.signIn(options)
      })
      expect(signIn).toHaveBeenLastCalledWith(options)
      expect(current.credential?.nonce).toBe(nonce)
      expect(current.credential).toBe(AppleAuth.getCurrentCredential())
    }),
    { numRuns: 25 }
  )
  expect(native.addListener).toHaveBeenCalledWith('credentialRevoked', expect.any(Function))
  await act(async () => native.addListener.mock.calls[0][1]())
  expect(current.credential).toBeNull()
  expect(AppleAuth.getCurrentCredential()).toBeNull()
  await render(null)
  expect(remove).toHaveBeenCalledTimes(1)
})

it.each([false, true])(
  'honors treatCancelAsError=%s and clears errors on sign-out',
  async (treatCancelAsError) => {
    await render(<Probe treatCancelAsError={treatCancelAsError} />)
    native.signIn.mockRejectedValue({ code: 1001 })
    await act(async () => {
      const request = current.signIn()
      if (treatCancelAsError) {
        await expect(request).rejects.toMatchObject({ code: ECode.Canceled })
      } else {
        await expect(request).resolves.toBeNull()
      }
    })
    expect(current.error?.code).toBe(treatCancelAsError ? ECode.Canceled : undefined)
    expect(current.isLoading).toBe(false)
    await act(async () => current.signOut())
    expect(current.error).toBeNull()
  }
)

it('stays busy until the first request finishes after a second call fails', async () => {
  await render(<Probe />)
  const request = Promise.withResolvers<{ identityToken: string }>()
  native.signIn.mockReturnValueOnce(request.promise).mockRejectedValue({ code: ECode.Failed })
  let first!: ReturnType<TUseAppleAuthResult['signIn']>
  await act(async () => {
    first = current.signIn()
  })
  await act(async () => {
    await expect(current.signIn()).rejects.toMatchObject({ code: ECode.Failed })
  })
  expect(current.isLoading).toBe(true)
  await act(async () => {
    request.resolve({ identityToken: 'token' })
    await first
  })
  expect(current.isLoading).toBe(false)
  expect(current.credential).toBe(AppleAuth.getCurrentCredential())
})

it('keeps the hook in sync with headless sign-in and sign-out', async () => {
  native.signIn.mockResolvedValue({ identityToken: 'token' })
  await render(<Probe />)
  await act(async () => {
    await AppleAuth.signIn()
  })
  expect(current.credential).toBe(AppleAuth.getCurrentCredential())
  await act(async () => AppleAuth.signOut())
  expect(current.credential).toBeNull()
})

it('shares credentials and configuration but keeps pending calls and errors local to each hook', async () => {
  Platform.OS = 'android'
  AppleAuth.configure({ clientId: '' })
  let other!: TUseAppleAuthResult
  function Observer() {
    const value = useAppleAuth()
    useLayoutEffect(() => {
      other = value
    }, [value])

    return null
  }

  await render(
    <>
      <Probe {...service} />
      <Observer />
    </>
  )
  expect([current.isConfigured, other.isConfigured]).toEqual([true, true])
  const request = Promise.withResolvers<{ identityToken: string }>()
  native.signIn.mockReturnValueOnce(request.promise).mockRejectedValue({ code: ECode.Failed })
  let first!: ReturnType<TUseAppleAuthResult['signIn']>
  await act(async () => {
    first = current.signIn()
  })
  expect([current.isLoading, other.isLoading]).toEqual([true, false])
  await act(async () => {
    await expect(other.signIn()).rejects.toMatchObject({ code: ECode.Failed })
    request.resolve({ identityToken: 'token' })
    await first
  })
  expect([current.isLoading, other.isLoading]).toEqual([false, false])
  expect(other.credential).toBe(current.credential)
  expect(other.credential?.identityToken).toBe('token')
  expect(current.error).toBeNull()
  expect(other.error?.code).toBe(ECode.Failed)
  await act(async () => other.signOut())
  expect([current.credential, other.credential, other.error]).toEqual([null, null, null])
})

it('reports a failed automatic replay through the default hook without an unhandled rejection', async () => {
  jest.spyOn(auth, 'claimWebRedirectReplay').mockReturnValueOnce(true)
  native.signIn.mockRejectedValue({ code: ECode.InvalidResponse })
  await render(<Probe />)
  expect(current.error?.code).toBe(ECode.InvalidResponse)
  expect(current.isLoading).toBe(false)
})

it('stays unavailable if the availability probe rejects', async () => {
  jest.spyOn(AppleAuth, 'isAvailable').mockRejectedValue(new Error('unavailable'))
  await render(<Probe />)
  expect(current.isAvailable).toBe(false)
})

it('ignores a late availability result from the first Strict Mode effect', async () => {
  const first = Promise.withResolvers<boolean>()
  jest.spyOn(AppleAuth, 'isAvailable').mockReturnValueOnce(first.promise).mockResolvedValue(true)
  await render(
    <StrictMode>
      <Probe />
    </StrictMode>
  )
  expect(current.isAvailable).toBe(true)
  await act(async () => first.resolve(false))
  expect(current.isAvailable).toBe(true)
})

it('offers a pending result to the latest custom button handler', async () => {
  const claim = jest
    .spyOn(auth, 'claimWebRedirectReplay')
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true)
  const first = jest.fn()
  const next = jest.fn()
  await render(<AppleButton onPress={first} />)
  await render(<AppleButton onPress={next} />)
  expect(claim).toHaveBeenCalledTimes(2)
  expect(first).not.toHaveBeenCalled()
  expect(next).toHaveBeenCalledTimes(1)
})

it('centers the default content and handles either outcome without requiring callbacks', async () => {
  native.signIn.mockResolvedValueOnce({ identityToken: 'token' }).mockRejectedValueOnce(new Error())
  const onError = jest.fn()
  await render(<AppleButton onError={onError} />)
  const { children, style } = button()
  expect(children).toMatchObject({
    props: {
      style: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
      children: [
        { props: { color: '#ffffff' } },
        { props: { style: expect.arrayContaining([{ fontWeight: '600', letterSpacing: -0.2 }]) } },
      ],
    },
  })
  if (typeof style !== 'function') {
    throw new Error('Expected the pressable style callback.')
  }
  expect(style({ pressed: false })).toMatchObject([
    { alignItems: 'center', justifyContent: 'center', minWidth: 200, paddingHorizontal: 16 },
    { width: '100%', height: 48, borderRadius: 8, backgroundColor: '#000000' },
    undefined,
  ])
  await pressButton()
  expect(onError).not.toHaveBeenCalled()
  expect(AppleAuth.getCurrentCredential()?.identityToken).toBe('token')
  await render(<AppleButton />)
  await pressButton()
  expect(native.signIn).toHaveBeenCalledTimes(2)
  expect(button().disabled).toBe(false)
})

it('preserves the label, mark and contrast for every button variant', async () => {
  const labels = {
    signIn: 'Sign in with Apple',
    continue: 'Continue with Apple',
    signUp: 'Sign up with Apple',
  }
  for (const buttonStyle of ['black', 'white', 'whiteOutline'] as const) {
    for (const buttonType of ['signIn', 'continue', 'signUp'] as const) {
      const height = buttonType === 'signIn' ? 48 : 52
      const disabled = buttonType === 'signUp'
      const black = buttonStyle === 'black'
      const color = black ? '#ffffff' : '#000000'
      await render(<AppleButton {...{ buttonType, buttonStyle, disabled, height }} />)
      const { style, children, accessibilityLabel } = button()
      expect(accessibilityLabel).toBe(labels[buttonType])
      expect(children).toMatchObject({
        props: {
          children: [
            { props: { color, size: Math.round(height * 0.38) } },
            {
              props: {
                children: labels[buttonType],
                style: expect.arrayContaining([{ color, fontSize: height === 52 ? 19 : 17 }]),
              },
            },
          ],
        },
      })
      if (typeof style !== 'function') {
        throw new Error('Expected the pressable style callback.')
      }
      for (const pressed of [false, true]) {
        expect(style({ pressed })).toContainEqual(
          expect.objectContaining({
            backgroundColor: black ? '#000000' : '#ffffff',
            borderColor: '#000000',
            borderWidth: buttonStyle === 'whiteOutline' ? 2 : 0,
            opacity: disabled ? 0.5 : pressed ? 0.86 : 1,
          })
        )
      }
    }
  }
  await render(
    <AppleButton label="Test" accessibilityLabel="Custom">
      Child
    </AppleButton>
  )
  expect(button()).toMatchObject({ children: 'Child', accessibilityLabel: 'Custom' })
})

it('passes through pressable props and respects custom presses, disabled and busy states', async () => {
  const press = jest.fn()
  await fc.assert(
    fc.asyncProperty(fc.boolean(), text, async (disabled, hint) => {
      press.mockClear()
      await render(
        <AppleButton
          testID="button"
          accessibilityHint={hint}
          disabled={disabled}
          accessibilityState={{ selected: true }}
          onPress={press}
        />
      )
      expect(button()).toMatchObject({
        accessibilityLabel: 'Sign in with Apple',
        accessibilityHint: hint,
        accessibilityRole: 'button',
        testID: 'button',
        disabled,
        accessibilityState: { disabled, busy: false, selected: true },
      })
      await act(async () => {
        button().onPress?.({} as never)
      })
      expect(press).toHaveBeenCalledTimes(disabled ? 0 : 1)
    }),
    { numRuns: 20 }
  )
  expect(native.signIn).not.toHaveBeenCalled()
})

it('settles a rejected custom handler during automatic replay without starting another sign-in', async () => {
  jest.spyOn(auth, 'claimWebRedirectReplay').mockReturnValueOnce(true)
  const onPress = jest.fn().mockRejectedValue(new Error('provider unavailable'))
  const onError = jest.fn()
  await render(
    <StrictMode>
      <AppleButton onPress={onPress} onError={onError} />
    </StrictMode>
  )
  expect(onPress).toHaveBeenCalledTimes(1)
  expect(onError).not.toHaveBeenCalled()
  expect(native.signIn).not.toHaveBeenCalled()
})

it('delivers an automatic sign-in once even if the default button prevents new presses', async () => {
  jest.spyOn(auth, 'claimWebRedirectReplay').mockReturnValueOnce(true)
  native.signIn.mockResolvedValue({ identityToken: 'token' })
  const onSuccess = jest.fn()
  await render(
    <StrictMode>
      <AppleButton disabled onSuccess={onSuccess} />
    </StrictMode>
  )
  expect(onSuccess).toHaveBeenCalledTimes(1)
  expect(onSuccess).toHaveBeenCalledWith(AppleAuth.getCurrentCredential())
})

it.each(['success', 'cancelled', 'error'])(
  'treats a burst of presses as a single %s attempt',
  async (outcome) => {
    const request = Promise.withResolvers<{ identityToken: string }>()
    native.signIn.mockReturnValue(request.promise)
    const success = jest.fn()
    const cancel = jest.fn()
    const error = jest.fn()
    await render(<AppleButton onSuccess={success} onCancel={cancel} onError={error} />)
    const press = button().onPress!
    await act(async () => {
      for (let i = 0; i < 5; i++) {
        press({} as never)
      }
    })
    expect(native.signIn).toHaveBeenCalledTimes(1)
    expect(button().accessibilityState).toMatchObject({ busy: true, disabled: true })
    await act(async () => {
      if (outcome === 'success') {
        request.resolve({ identityToken: 'example' })
      } else {
        request.reject({ code: outcome === 'cancelled' ? ECode.Canceled : ECode.Failed })
      }
    })
    expect(success).toHaveBeenCalledTimes(Number(outcome === 'success'))
    expect(cancel).toHaveBeenCalledTimes(Number(outcome === 'cancelled'))
    expect(error).toHaveBeenCalledTimes(Number(outcome === 'error'))
    expect(button().accessibilityState).toMatchObject({ busy: false, disabled: false })
  }
)
