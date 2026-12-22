import * as fc from 'fast-check'
import { createHash } from 'node:crypto'

import { AppleAuthError, EAppleAuthErrorCode } from '../errors'
import { generateNonce, sha256Hex } from '../nonce'
import { stubGlobal, text } from './mocks/runtime'

it('matches Node for UTF-8 input and every SHA-256 padding boundary up to four blocks', async () => {
  const check = (message: string) => {
    expect(sha256Hex(message)).toBe(createHash('sha256').update(message, 'utf8').digest('hex'))
  }
  for (let n = 0; n <= 256; n++) {
    check('a'.repeat(n))
  }
  await fc.assert(fc.property(text, check), { examples: [['abc'], ['Sign in € 🍎'], ['\ud800']] })
})

it('draws a fresh 32-byte nonce by default', () => {
  const values = Array.from({ length: 20 }, () => generateNonce())
  expect(new Set(values).size).toBe(values.length)
  expect(values.every((value) => /^[a-f0-9]{64}$/.test(value))).toBe(true)
})

it('prefers Web Crypto and encodes the exact random bytes as lowercase hex', async () => {
  const uuidv4 = jest.fn()
  stubGlobal('expo', { uuidv4 })

  await fc.assert(
    fc.property(fc.uint8Array({ maxLength: 256 }), (bytes) => {
      stubGlobal('crypto', {
        getRandomValues: (out: Uint8Array) => out.set(bytes),
      })

      expect(generateNonce(bytes.length)).toBe(Buffer.from(bytes).toString('hex'))
      expect(uuidv4).not.toHaveBeenCalled()
    })
  )
})

it('fills every requested byte across the Web Crypto per-call limit', () => {
  const limit = 65_536
  const getRandomValues = jest.fn((chunk: Uint8Array) => {
    if (chunk.length > limit) {
      throw new Error('Web Crypto quota exceeded')
    }

    return chunk.fill(1 + chunk.byteOffset / limit)
  })
  stubGlobal('crypto', { getRandomValues })
  for (const size of [limit - 1, limit, limit + 1, limit * 2 - 1, limit * 2, limit * 2 + 1]) {
    getRandomValues.mockClear()
    const expected = Buffer.alloc(size)
    for (let i = 0; i < size; i++) {
      expected[i] = 1 + Math.floor(i / limit)
    }
    expect(generateNonce(size)).toBe(expected.toString('hex'))
    expect(getRandomValues).toHaveBeenCalledTimes(Math.ceil(size / limit))
  }
})

it('uses exactly 30 random hex digits per Expo UUID when Web Crypto is absent', async () => {
  stubGlobal('crypto', undefined)

  await fc.assert(
    fc.property(
      fc.array(fc.uuid({ version: 4 }), { minLength: 3, maxLength: 8 }),
      fc.nat(14),
      (uuids, skip) => {
        const size = uuids.length * 15 - skip
        const digits = uuids
          .map((value) => {
            const [first, second, version, variant, last] = value.split('-')

            return first + second + version.slice(1) + variant.slice(1) + last
          })
          .join('')
        let count = 0
        stubGlobal('expo', { uuidv4: () => uuids[count++].toUpperCase() })

        expect(generateNonce(size)).toBe(digits.slice(0, size * 2))
        expect(count).toBe(uuids.length)
        count = 0
        expect(generateNonce()).toBe(digits.slice(0, 64))
        expect(count).toBe(3)
      }
    )
  )
})

it.each([undefined, { uuidv4: () => 'invalid' }])(
  'fails without a working randomness source',
  (expo) => {
    stubGlobal('crypto', undefined)
    stubGlobal('expo', expo)
    const random = jest.spyOn(Math, 'random')

    expect(() => generateNonce()).toThrow(AppleAuthError)
    expect(() => generateNonce()).toThrow(
      expect.objectContaining({ code: EAppleAuthErrorCode.Failed })
    )
    expect(random).not.toHaveBeenCalled()
  }
)
