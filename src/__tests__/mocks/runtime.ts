import * as fc from 'fast-check'

import type { TAppleScope } from '../../types'

export const text = fc.string({ unit: 'grapheme' })
export const scopes = fc.array(fc.constantFrom<TAppleScope>('name', 'email', 'fullName'))
export const service = { clientId: 'example.web', redirectUri: 'https://app.example.com/callback' }

export const webParams = {
  ...service,
  nonce: 'digest',
  rawNonce: 'raw',
  state: 'state',
  scopes: ['name', 'email', 'fullName'] as TAppleScope[],
}

export function expectedScope(values: TAppleScope[]): string {
  const names = values.map((value) => (value === 'fullName' ? 'name' : value))

  return names.filter((name, index) => names.indexOf(name) === index).join(' ')
}

export function jwt(payload: unknown): string {
  return 'a.' + Buffer.from(JSON.stringify(payload)).toString('base64url') + '.c'
}

const originals = new Map<string, PropertyDescriptor | undefined>()

/** Remember the real browser or Node descriptor only once across all generated cases. */
export function stubGlobal(key: string, value: unknown): void {
  if (!originals.has(key)) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
  }
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

afterEach(() => {
  for (const [key, descriptor] of originals) {
    if (descriptor) {
      Object.defineProperty(globalThis, key, descriptor)
    } else {
      Reflect.deleteProperty(globalThis, key)
    }
  }
  originals.clear()
  jest.restoreAllMocks()
})
