import * as fc from 'fast-check'

import { decodeJwtPayload, readJsonObject, toAppleCredential } from '../credential'
import { EAppleAuthErrorCode } from '../errors'
import { jwt, text, stubGlobal } from './mocks/runtime'

const field = fc.oneof(fc.constantFrom(null, undefined, '', ' \n'), text)
const profile = fc.record({
  user: field,
  email: field,
  givenName: field,
  familyName: field,
  middleName: field,
  namePrefix: field,
  nameSuffix: field,
  nickname: field,
  state: field,
  authorizationCode: field,
})

it('rejects missing or blank identity tokens', async () => {
  await fc.assert(
    fc.property(fc.constantFrom(null, undefined, '', ' ', '\t\n'), text, (identityToken, nonce) => {
      expect(() => toAppleCredential({ identityToken }, nonce)).toThrow(
        expect.objectContaining({
          code: EAppleAuthErrorCode.MissingIdentityToken,
          message: expect.stringContaining('identity token'),
        })
      )
    })
  )
})

it('normalizes every field, fills only missing id and email, and preserves the raw nonce', async () => {
  await fc.assert(
    fc.property(profile, text, text, text, (input, nonce, sub, email) => {
      const identityToken = jwt({ sub, email, givenName: 'ignored' })
      const result = toAppleCredential(
        { ...input, identityToken: ' ' + identityToken + ' ' },
        nonce
      )
      const { user, state, authorizationCode, ...names } = input
      expect(result).toEqual({
        nonce,
        identityToken,
        state: state?.trim() || null,
        authorizationCode: authorizationCode?.trim() || null,
        realUserStatus: 'unknown',
        user: {
          ...Object.fromEntries(Object.entries(names).map(([k, v]) => [k, v?.trim() || null])),
          id: user?.trim() || sub.trim() || null,
          email: input.email?.trim() || email.trim() || null,
        },
      })
    })
  )
})

it.each([
  ['2', 'likelyReal'],
  ['likelyReal', 'likelyReal'],
  ['0', 'unsupported'],
  ['3', 'unsupported'],
  ['unsupported', 'unsupported'],
  ['1', 'unknown'],
  ['other', 'unknown'],
])('maps real-user status %s to %s', (realUserStatus, expected) => {
  expect(toAppleCredential({ identityToken: 't', realUserStatus }, 'n').realUserStatus).toBe(
    expected
  )
})

it('round-trips UTF-8 payloads through the browser decoder', async () => {
  await fc.assert(
    fc.property(text, (sub) => {
      expect(decodeJwtPayload(jwt({ sub }))).toEqual({ sub })
    }),
    { examples: [['🍎']] }
  )
})

it('requires serialized objects and never coerces values into JSON strings', () => {
  const toString = jest.fn(() => '{"sub":"coerced"}')
  for (const raw of [{ toString }, ['{}'], '{"x":', '[]', 'false', '0', '""', 'null']) {
    expect(readJsonObject(raw)).toBeNull()
  }
  expect(toString).not.toHaveBeenCalled()
})

it('accepts URL-safe claims in browsers that require padded base64 without a Buffer', () => {
  const decode = globalThis.atob
  const payload = { sub: '🍎🍏🍊', email: 'test@example.com' }
  const token = jwt(payload)
  const expected = Buffer.from(JSON.stringify(payload)).toString('base64')
  const decoder = jest.fn(decode)
  stubGlobal('Buffer', undefined)
  stubGlobal('atob', decoder)
  expect(decodeJwtPayload(token)).toEqual(payload)
  expect(decoder).toHaveBeenCalledWith(expected)
  expect(decodeJwtPayload('a..c')).toBeNull()
  expect(decoder).toHaveBeenCalledTimes(1)
})

it('only decodes claims when the profile is missing an ID or email', () => {
  const identityToken = jwt({ sub: 'id', email: 'test@example.com' })
  const decoder = jest.spyOn(globalThis, 'atob')
  toAppleCredential({ identityToken, user: 'profile', email: 'first@example.com' }, 'raw')
  expect(decoder).not.toHaveBeenCalled()
  const result = toAppleCredential({ identityToken, user: 'profile' }, 'raw')
  expect(result.user).toMatchObject({ id: 'profile', email: 'test@example.com' })
  expect(decoder).toHaveBeenCalledTimes(1)
})

it('reads plain ASCII claims on runtimes without a UTF-8 decoder', () => {
  const payload = { sub: 'returning', email: 'test@example.com' }
  stubGlobal('TextDecoder', undefined)
  expect(decodeJwtPayload(jwt(payload))).toEqual(payload)
})

it('falls back to Buffer for UTF-8 and still accepts a token when neither decoder exists', () => {
  const token = jwt({ sub: '🍎' })
  stubGlobal('atob', undefined)

  expect(decodeJwtPayload(token)).toEqual({ sub: '🍎' })
  stubGlobal('Buffer', undefined)

  expect(toAppleCredential({ identityToken: token }, 'raw').user.id).toBeNull()
})

it('ignores non-object claims, malformed payloads and absent claim strings', async () => {
  await fc.assert(
    fc.property(
      fc.oneof(fc.integer(), fc.boolean(), text, fc.array(text), fc.constant(null)),
      (other) => {
        expect(decodeJwtPayload(jwt(other))).toBeNull()
        expect(
          toAppleCredential({ identityToken: jwt({ sub: other, email: other }) }, 'n').user
        ).toMatchObject({
          id: typeof other === 'string' ? other.trim() || null : null,
          email: typeof other === 'string' ? other.trim() || null : null,
        })
      }
    )
  )
  expect(decodeJwtPayload('not-a-jwt')).toBeNull()
  expect(decodeJwtPayload('a.!.c')).toBeNull()
})
