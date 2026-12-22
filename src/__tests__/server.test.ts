import * as fc from 'fast-check'

import {
  EWebRedirectStorage as EKeys,
  handleAppleWebRedirect,
  webRedirectBridgeDocument,
} from '../server'
import { runBridge } from './mocks/bridge'
import { service, text } from './mocks/runtime'

function bridge(body: string, pending: string | null, blocked = false) {
  return runBridge(
    webRedirectBridgeDocument(body),
    blocked
      ? undefined
      : { getItem: (key) => (key === EKeys.pending ? pending : null), setItem: jest.fn() }
  )
}

it('uses the first value of each Apple field, drops empty values, and preserves the local return path', async () => {
  const fields = fc.record(
    { id_token: text, code: text, state: text, user: text, error: text },
    { requiredKeys: [] }
  )
  await fc.assert(
    fc.property(fields, text, (values, query) => {
      const body = new URLSearchParams({ ...values, extra: 'ignored' })
      if (values.code !== undefined) {
        body.append('code', 'later')
      }
      const returnTo = '/account?' + new URLSearchParams({ query }) + '#home'
      expect(bridge(body.toString(), JSON.stringify({ returnTo }))).toEqual({
        posted: Object.fromEntries(Object.entries(values).filter(([, value]) => value)),
        destination: returnTo,
      })
    }),
    { examples: [[{ user: '</script>\u2028\u2029', code: '', id_token: 'value' }, 'a=1&b=2']] }
  )
})

it('falls back to the root on unavailable storage, unreadable data or a nonlocal path', async () => {
  for (const raw of [null, '{', '{}', 'null']) {
    expect(bridge('', raw).destination).toBe('/')
  }
  expect(bridge('', null, true).destination).toBe('/')
  await fc.assert(
    fc.property(
      fc.oneof(
        text,
        fc.integer(),
        fc.constantFrom('//example.test', '/\\example.test', 'https://example.test', '/\t/path')
      ),
      (returnTo) => {
        const { destination } = bridge('', JSON.stringify({ returnTo }))
        expect(new URL(destination, service.redirectUri).origin).toBe(
          new URL(service.redirectUri).origin
        )
        if (
          typeof returnTo !== 'string' ||
          !returnTo.startsWith('/') ||
          /^\/[/\\]/.test(returnTo)
        ) {
          expect(destination).toBe('/')
        }
      }
    ),
    { examples: [['/\t/path'], ['//example.test'], ['/\\example.test'], [5], ['']] }
  )
})

it('accepts only POST and never allows the bridge response to be cached', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom('POST', 'HEAD', 'GET', 'DELETE', 'OPTIONS', 'PUT', 'PATCH'),
      text,
      async (method, value) => {
        const body = method === 'POST' ? new URLSearchParams({ user: value }).toString() : undefined
        const response = await handleAppleWebRedirect(
          new Request(service.redirectUri, { method, body })
        )
        const html = await response.text()
        if (method !== 'POST') {
          expect(response.status).toBe(405)
          expect(response.headers.get('Allow')).toBe('POST')
          expect(html).toBe('')

          return
        }
        expect(response.status).toBe(200)
        expect(Object.fromEntries(response.headers)).toMatchObject({
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
          'referrer-policy': 'no-referrer',
          'x-content-type-options': 'nosniff',
        })
        expect(html).toBe(webRedirectBridgeDocument(body!))
        expect(html).toMatch(
          /^<!doctype html>.*<meta charset="utf-8">.*<meta name="referrer" content="no-referrer">.*<title>Signing in<\/title>/s
        )
      }
    ),
    {
      examples: [
        ['POST', ''],
        ['GET', ''],
      ],
    }
  )
})
