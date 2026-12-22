import { TextDecoder, TextEncoder } from 'node:util'
import { act, useLayoutEffect, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Platform, Pressable } from 'react-native'

import { stubGlobal } from './runtime'
import { AppleAuth } from '../../apple-auth'
import type { TUseAppleAuthOptions, TUseAppleAuthResult } from '../../types'
import { useAppleAuth } from '../../use-apple-auth'

export const native = { isAvailable: () => true, signIn: jest.fn(), addListener: jest.fn() }
export const remove = jest.fn()
let root: Root
export let container: HTMLDivElement
export let current: TUseAppleAuthResult

export function Probe(options: TUseAppleAuthOptions) {
  const snapshot = useAppleAuth(Object.keys(options).length ? options : undefined)
  useLayoutEffect(() => {
    current = snapshot
  }, [snapshot])

  return null
}

export async function render(element: ReactNode) {
  await act(async () => root.render(element))
}

export function button() {
  return jest.mocked(Pressable).mock.calls.at(-1)![0]
}

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, TextEncoder, TextDecoder })
})

beforeEach(async () => {
  Platform.OS = 'ios'
  jest.resetAllMocks()
  native.addListener.mockReturnValue({ remove })
  stubGlobal('expo', { modules: { ExpoAppleSignIn: native } })
  await AppleAuth.signOut()
  container = document.createElement('div')
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
})

export async function pressButton() {
  await act(async () => {
    await button().onPress!({} as never)
  })
}
