import { test } from '@e2e-dev/web'
import { expect } from 'e2e'

import { EWebRedirectStorage } from '../src/server'

const claims = Buffer.from(JSON.stringify({ sub: 'account', email: 'return@example.com' }))
const token = 'example.' + claims.toString('base64url') + '.signature'
const state = 'state + / & ='
const profile = JSON.stringify({ email: 'first@example.com', name: { firstName: 'Renée' } })
const returnTo = '/account?from=sign-in&step=2#profile'

for (const [name, fields, message] of [
  ['first approval', { id_token: token, user: profile }, 'user: account email: first@example.com'],
  ['returning user', { id_token: token }, 'user: account email: return@example.com'],
  ['cancel', { error: 'access_denied' }, 'Canceled'],
  ['provider error', { error: 'invalid_request' }, 'Apple sign-in failed: invalid_request'],
  ['missing token', { code: 'code-only' }, 'Apple did not return an identity token.'],
  ['missing state', { state: '', id_token: token }, 'state that does not match this page'],
] as const) {
  test('handles a form POST for ' + name + ' exactly once', async ({ app, screen, browser }) => {
    await app.open('/')
    const status = screen.getByTestId('status-message')
    await expect(status).toHaveText('Tap Sign in with Apple')
    await browser.evaluate(
      ({ key, pending, fields }) => {
        sessionStorage.setItem(key, JSON.stringify(pending))
        const form = document.createElement('form')
        form.method = 'POST'
        form.action = '/auth/callback'
        for (const [name, value] of Object.entries(fields)) {
          const field = document.createElement('input')
          field.type = 'hidden'
          field.name = name
          field.value = value
          form.appendChild(field)
        }
        document.body.appendChild(form)
        form.submit()

        return null
      },
      {
        key: EWebRedirectStorage.pending,
        pending: { rawNonce: 'example-raw', state, returnTo },
        fields: { state, ...fields },
      }
    )
    await expect(browser).toHaveURL(returnTo)
    await expect(status).toContainText(message)
    expect(
      await browser.evaluate(
        (keys) => Object.values(keys).map((key) => sessionStorage.getItem(key)),
        EWebRedirectStorage
      )
    ).toEqual([null, null])
    await browser.reload()
    await expect(status).toHaveText('Tap Sign in with Apple')
  })
}
