import { test } from '@e2e-dev/web'
import { expect } from 'e2e'

test('renders the example app on web', async ({ app, screen, browser }) => {
  await app.open('/')

  await expect(screen.getByText('expo-apple-sign-in')).toBeVisible({ timeout: 120_000 })
  await expect(screen.getByTestId('platform-meta')).toContainText('web')
  await expect(screen.getByTestId('platform-meta')).toContainText('available: yes', {
    timeout: 30_000,
  })
  await expect(screen.getByRole('button', 'Sign in with Apple')).toBeVisible()
  await expect(screen.getByRole('button', 'Sign in with Apple')).toBeEnabled()
  await expect(screen.getByTestId('status-message')).toHaveText('Tap Sign in with Apple')
  const appearance = await browser.evaluate(() => {
    const button = document.querySelector('[data-testid="sign-in-button"]')!
    const label = button.querySelector('svg')!.nextElementSibling!
    const { cursor, userSelect } = getComputedStyle(button)

    return { cursor, userSelect, wordSpacing: getComputedStyle(label).wordSpacing }
  })
  expect(appearance).toEqual({ cursor: 'pointer', userSelect: 'none', wordSpacing: '1px' })
})

test('reports the missing web configuration', async ({ app, screen }) => {
  await app.open('/')

  await expect(screen.getByTestId('sign-in-button')).toBeVisible({ timeout: 120_000 })
  await screen.getByTestId('sign-in-button').tap()
  await expect(screen.getByTestId('status-message')).toHaveText(
    'AppleAuth.configure({ clientId, redirectUri }) is required on web. clientId is the Apple Services ID.',
    { timeout: 30_000 }
  )
})

test('centers the sign-in button at phone, tablet and desktop widths', async ({
  app,
  screen,
  browser,
}) => {
  await app.open('/')
  await expect(screen.getByTestId('sign-in-button')).toBeVisible({ timeout: 120_000 })
  for (const width of [320, 375, 390, 768, 1280]) {
    await browser.setViewport({ width, height: 844 })
    const centered = await browser.evaluate(() => {
      const rect = document.querySelector('[data-testid="sign-in-button"]')!.getBoundingClientRect()

      return Math.abs(rect.left + rect.right - window.innerWidth) <= 1
    })
    expect(centered).toBe(true)
  }
})

function seedRedirectReturn(result: Record<string, string>): null {
  sessionStorage.setItem(
    'expo-apple-sign-in.web-pending',
    JSON.stringify({ state: 'e2e-state', rawNonce: 'e2e-raw-nonce', returnTo: '/' })
  )
  sessionStorage.setItem('expo-apple-sign-in.web-result', JSON.stringify(result))

  return null
}

const claims = Buffer.from(
  JSON.stringify({ sub: '000000.e2e', email: 'e2e@example.com' })
).toString('base64url')

test('displays the profile and only the token length after a redirect', async ({
  app,
  screen,
  browser,
}) => {
  await app.open('/')
  await expect(screen.getByTestId('sign-in-button')).toBeVisible({ timeout: 120_000 })
  for (const length of [1, 64, 1024]) {
    const token = 'sample.' + claims + '.' + 'x'.repeat(length)
    await browser.evaluate(seedRedirectReturn, {
      code: 'e2e-code',
      state: 'e2e-state',
      id_token: token,
    })
    await browser.reload()
    const status = screen.getByTestId('status-message')
    await expect(status).toHaveText(
      'user: 000000.e2e email: e2e@example.com token: ' + token.length + ' characters',
      { timeout: 30_000 }
    )
    const exposed = await browser.evaluate(() =>
      /sample\.|e2e-code|e2e-raw-nonce/.test(document.body.innerText)
    )
    expect(exposed).toBe(false)
  }
})

for (const [name, result, message] of [
  ['cancelled', { error: 'user_cancelled_authorize', state: 'e2e-state' }, 'Canceled'],
  [
    'mismatched',
    { id_token: 'x.y.z', state: 'other-state' },
    'Apple sign-in returned a state that does not match this page.',
  ],
] as const) {
  test('reports a ' + name + ' redirect return', async ({ app, screen, browser }) => {
    await app.open('/')
    await expect(screen.getByTestId('sign-in-button')).toBeVisible({ timeout: 120_000 })
    await browser.evaluate(seedRedirectReturn, result)
    await browser.reload()
    await expect(screen.getByTestId('status-message')).toHaveText(message, { timeout: 30_000 })
  })
}
