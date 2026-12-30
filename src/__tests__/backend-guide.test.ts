import * as fc from 'fast-check'

import { sha256Hex } from '../nonce'
import { guideExample } from './mocks/documentation'
import { service, text } from './mocks/runtime'

const page = 'guides/backend'

it('keeps both Apple relay domains and reads privacy and verification independently', async () => {
  const jwtVerify = jest.fn()
  const { verifyAppleIdentityToken } = guideExample<{
    verifyAppleIdentityToken: (
      token: string,
      nonce: string,
      audiences: string[]
    ) => Promise<unknown>
  }>(page, 'verify-apple-token.ts', { jose: { jwtVerify, createRemoteJWKSet: jest.fn() } })
  const claims = [true, 'true', false, 'false', undefined]
  const addresses = [
    'a@privaterelay.appleid.com',
    'a@private.icloud.com',
    'a@example.com',
    '',
    undefined,
  ]
  for (const email of addresses) {
    for (const privacy of claims) {
      for (const verified of claims) {
        jwtVerify.mockResolvedValueOnce({
          payload: {
            sub: 'account',
            nonce: sha256Hex('raw'),
            email,
            is_private_email: privacy,
            email_verified: verified,
          },
        })
        await expect(
          verifyAppleIdentityToken('sample', 'raw', [service.clientId])
        ).resolves.toMatchObject({
          appleUserId: 'account',
          email: email || null,
          isPrivateEmail: String(privacy) === 'true',
          emailVerified: String(verified) === 'true',
        })
      }
    }
  }
})

it('passes the server’s expected client and nonce to the verifier in the sign-in guide', async () => {
  const jwtVerify = jest.fn()
  const keys = jest.fn()
  const createRemoteJWKSet = jest.fn().mockReturnValue(keys)
  const verifier = guideExample(page, 'verify-apple-token.ts', {
    jose: { jwtVerify, createRemoteJWKSet },
  })
  const { handleAppleSignIn } = guideExample<{
    handleAppleSignIn: (
      body: { identityToken: string },
      attempt: { clientId: string; rawNonce: string }
    ) => Promise<string>
  }>(page, 'sign-in-handler.ts', { './verify-apple-token': verifier })
  expect(createRemoteJWKSet).toHaveBeenCalledWith(new URL('https://appleid.apple.com/auth/keys'))
  const body = { identityToken: 'example' }
  await fc.assert(
    fc.asyncProperty(
      text,
      fc.constantFrom(service.clientId, 'com.example.ios'),
      async (rawNonce, clientId) => {
        const attempt = { rawNonce, clientId }
        const payload = { sub: 'account', nonce: sha256Hex(rawNonce) }
        jwtVerify.mockResolvedValue({ payload })
        await expect(handleAppleSignIn(body, attempt)).resolves.toBe(payload.sub)
        expect(jwtVerify).toHaveBeenLastCalledWith(body.identityToken, keys, {
          issuer: 'https://appleid.apple.com',
          audience: [clientId],
          algorithms: ['RS256'],
          requiredClaims: ['exp', 'sub', 'nonce'],
        })
        await expect(
          handleAppleSignIn(body, { ...attempt, rawNonce: rawNonce + '!' })
        ).rejects.toThrow(/nonce/)
        for (const sub of [' ', null, 7, undefined]) {
          jwtVerify.mockResolvedValueOnce({ payload: { ...payload, sub } })
          await expect(handleAppleSignIn(body, attempt)).rejects.toThrow(/subject/)
        }
        for (const nonce of ['', true, null, undefined]) {
          jwtVerify.mockResolvedValueOnce({ payload: { ...payload, nonce } })
          await expect(handleAppleSignIn(body, attempt)).rejects.toThrow(/nonce/)
        }
      }
    ),
    { numRuns: 20 }
  )
  const failure = new Error('Verification failed')
  jwtVerify.mockRejectedValueOnce(failure)
  await expect(handleAppleSignIn(body, { clientId: 'app', rawNonce: 'raw' })).rejects.toBe(failure)
})

it.each([undefined, service.redirectUri])(
  'uses the original Return URL (%s) when the documented exchange calls Apple',
  async (redirectUri) => {
    const fetch = jest.fn()
    const createAppleClientSecret = jest.fn().mockResolvedValue('example')
    const { exchangeAppleCode } = guideExample<{
      exchangeAppleCode: (code: string, clientId: string, uri?: string) => Promise<unknown>
    }>(
      page,
      'exchange-apple-code.ts',
      { './apple-client-secret': { createAppleClientSecret } },
      { fetch }
    )
    const clientId = redirectUri ? service.clientId : 'com.example.ios'
    const tokens = { refresh_token: 'refresh', id_token: 'identity' }
    fetch.mockResolvedValueOnce(Response.json(tokens))
    await expect(exchangeAppleCode('code +&=', clientId, redirectUri)).resolves.toEqual(tokens)
    expect(createAppleClientSecret).toHaveBeenCalledWith(clientId)
    const [url, options] = fetch.mock.calls[0]
    expect(url).toBe('https://appleid.apple.com/auth/token')
    expect(options.method).toBe('POST')
    expect(Object.fromEntries(options.body)).toEqual({
      code: 'code +&=',
      client_id: clientId,
      client_secret: 'example',
      grant_type: 'authorization_code',
      ...(redirectUri ? { redirect_uri: redirectUri } : {}),
    })
    for (const partial of [
      null,
      [],
      {},
      { id_token: 'id' },
      { refresh_token: 'refresh' },
      { ...tokens, id_token: 42 },
      { ...tokens, refresh_token: {} },
      { ...tokens, id_token: ' ' },
      { ...tokens, refresh_token: '\t' },
    ]) {
      fetch.mockResolvedValueOnce(Response.json(partial))
      await expect(exchangeAppleCode('code', clientId, redirectUri)).rejects.toThrow(/incomplete/)
    }
    fetch.mockResolvedValueOnce(new Response('not JSON'))
    await expect(exchangeAppleCode('code', clientId, redirectUri)).rejects.toMatchObject({
      name: 'SyntaxError',
    })
    fetch.mockRejectedValueOnce(new Error('offline'))
    await expect(exchangeAppleCode('code', clientId, redirectUri)).rejects.toThrow('offline')
    fetch.mockResolvedValueOnce(new Response(null, { status: 400 }))
    await expect(exchangeAppleCode('code', clientId, redirectUri)).rejects.toThrow(/400/)
  }
)

it('builds the documented client secret from the configured key and the current client ID', async () => {
  const signer = {
    setProtectedHeader: jest.fn().mockReturnThis(),
    setIssuer: jest.fn().mockReturnThis(),
    setSubject: jest.fn().mockReturnThis(),
    setAudience: jest.fn().mockReturnThis(),
    setIssuedAt: jest.fn().mockReturnThis(),
    setExpirationTime: jest.fn().mockReturnThis(),
    sign: jest.fn().mockResolvedValue('example'),
  }
  const key = {}
  const importPKCS8 = jest.fn().mockResolvedValue(key)
  const SignJWT = jest.fn().mockReturnValue(signer)
  const env = { APPLE_PRIVATE_KEY: 'line 1\\nline 2', APPLE_KEY_ID: 'key', APPLE_TEAM_ID: 'team' }
  const { createAppleClientSecret } = guideExample<{
    createAppleClientSecret: (clientId: string) => Promise<string>
  }>(page, 'apple-client-secret.ts', { jose: { importPKCS8, SignJWT } }, { process: { env } })

  for (const clientId of ['com.example.ios', service.clientId]) {
    await expect(createAppleClientSecret(clientId)).resolves.toBe('example')
    expect(importPKCS8).toHaveBeenLastCalledWith('line 1\nline 2', 'ES256')
    expect(signer.setSubject).toHaveBeenLastCalledWith(clientId)
    expect(signer.setProtectedHeader).toHaveBeenLastCalledWith({ alg: 'ES256', kid: 'key' })
    expect(signer.setIssuer).toHaveBeenLastCalledWith('team')
    expect(signer.setAudience).toHaveBeenLastCalledWith('https://appleid.apple.com')
    expect(signer.setIssuedAt).toHaveBeenLastCalledWith()
    expect(signer.setExpirationTime).toHaveBeenLastCalledWith('1h')
    expect(signer.sign).toHaveBeenLastCalledWith(key)
  }
  for (const name of Object.keys(env) as (keyof typeof env)[]) {
    const saved = env[name]
    env[name] = ''
    await expect(createAppleClientSecret(service.clientId)).rejects.toThrow(name)
    env[name] = saved
  }
  expect(signer.sign).toHaveBeenCalledTimes(2)
})

it('revokes the stored refresh token with the same client and reports failures in the guide', async () => {
  const fetch = jest.fn()
  const createAppleClientSecret = jest.fn().mockResolvedValue('example')
  const { revokeAppleRefreshToken } = guideExample<{
    revokeAppleRefreshToken: (token: string, clientId: string) => Promise<void>
  }>(
    page,
    'revoke-apple-token.ts',
    { './apple-client-secret': { createAppleClientSecret } },
    { fetch }
  )

  for (const clientId of [service.clientId, 'com.example.ios']) {
    fetch.mockResolvedValueOnce(new Response(null, { status: 200 }))
    await expect(revokeAppleRefreshToken('token +&=', clientId)).resolves.toBeUndefined()
    expect(createAppleClientSecret).toHaveBeenLastCalledWith(clientId)
    const [url, options] = fetch.mock.calls.at(-1)!
    expect(url).toBe('https://appleid.apple.com/auth/revoke')
    expect(options.method).toBe('POST')
    expect(Object.fromEntries(options.body)).toEqual({
      client_id: clientId,
      client_secret: 'example',
      token: 'token +&=',
    })
  }
  fetch.mockResolvedValueOnce(new Response(null, { status: 400 }))
  await expect(revokeAppleRefreshToken('token', service.clientId)).rejects.toThrow(/400/)
  createAppleClientSecret.mockRejectedValueOnce(new Error('missing configuration'))
  await expect(revokeAppleRefreshToken('token', service.clientId)).rejects.toThrow(/configuration/)
  expect(fetch).toHaveBeenCalledTimes(3)
})
