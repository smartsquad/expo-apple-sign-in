import { test } from '@e2e-dev/web'
import { expect } from 'e2e'
import { readdirSync } from 'node:fs'

test('home page', async ({ app, screen, browser }) => {
  await app.open('/')

  await expect(browser).toHaveTitle(/Expo Apple Sign In/, { timeout: 30_000 })
  await expect(screen.getByText('Sign in with Apple for Expo')).toBeVisible()
  await expect(screen.getByText('Use a development build on iOS and Android.')).toBeVisible()
  await screen.getByRole('link', 'check your iOS build settings').tap()
  await expect(browser).toHaveURL('/getting-started/compatibility.html')
  await expect(screen.getByText('Expo SDK 59 beta')).toBeVisible()
  await expect(screen.getByRole('row', /Expo SDK 60 Pending/)).toBeVisible()
})

test('opens the installed docs site and its icons from the published domain', async ({
  app,
  browser,
}) => {
  await app.open('/')
  const manifest = await browser.evaluate(async () => {
    const url = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!.href
    const { start_url, scope, icons } = await (await fetch(url)).json()
    const images = await Promise.all(
      icons.map(async ({ src }: { src: string }) => {
        const image = new Image()
        image.src = new URL(src, url).href
        await image.decode()

        return image.naturalWidth
      })
    )

    return {
      start: new URL(start_url, url).href,
      scope: new URL(scope, url).href,
      images,
      home: location.href,
    }
  })
  expect(manifest.start).toBe(manifest.home)
  expect(manifest.scope).toBe(manifest.home)
  expect(manifest.images.length).toBeGreaterThan(0)
  expect(manifest.images.every((width: number) => width > 0)).toBe(true)
})

for (const [path, title] of [
  ['/intro.html', 'Introduction'],
  ['/comparison.html', 'Comparison'],
  ['/getting-started/installation.html', 'Installation'],
  ['/reference/api.html', 'API'],
]) {
  test(title + ' is served from the domain root', async ({ app, screen, browser }) => {
    await app.open(path)
    await expect(browser).toHaveTitle(new RegExp(title), { timeout: 30_000 })
    await expect(browser).toHaveURL(path)
    await expect(screen.getByRole('heading', { level: 1 })).toContainText(title)
    const head = await browser.evaluate(() => ({
      canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? null,
      favicon:
        document.querySelector('link[rel="icon"][sizes="any"]')?.getAttribute('href') ?? null,
    }))
    expect(head).toEqual({
      canonical: 'https://exsi.smartsquad.io' + path,
      favicon: '/favicon.ico',
    })
  })
}

test('publishes every page and resolves local links to the right headings', async ({
  app,
  browser,
}) => {
  await app.open('/')
  const pages = readdirSync('docs', { recursive: true, encoding: 'utf8' })
    .filter((name) => !name.startsWith('.') && name.endsWith('.md'))
    .map((name) =>
      name === 'index.md' ? '/' : '/' + name.replaceAll('\\', '/').replace(/\.md$/, '.html')
    )
  const report = await browser.evaluate(async () => {
    const parser = new DOMParser()
    const sitemap = parser.parseFromString(await (await fetch('/sitemap.xml')).text(), 'text/xml')
    const urls = Array.from(sitemap.querySelectorAll('loc'), (node) => new URL(node.textContent!))
    const docs = new Map<string, Document>()
    const issues: string[] = []
    await Promise.all(
      urls.map(async ({ href, pathname }) => {
        const response = await fetch(pathname)
        const doc = parser.parseFromString(await response.text(), 'text/html')
        if (!response.ok || response.redirected) {
          issues.push(pathname + ' failed to load directly (HTTP ' + response.status + ')')
        }
        if (doc.querySelector('link[rel="canonical"]')?.getAttribute('href') !== href) {
          issues.push(pathname + ' has no matching canonical URL')
        }
        docs.set(pathname, doc)
      })
    )
    for (const page of urls) {
      const doc = docs.get(page.pathname)!
      for (const anchor of doc.querySelectorAll('a[href]')) {
        const link = new URL(anchor.getAttribute('href')!, page)
        if (link.origin !== page.origin) {
          continue
        }
        const destination = docs.get(link.pathname)
        if (
          !destination ||
          (link.hash && !destination.getElementById(decodeURIComponent(link.hash.slice(1))))
        ) {
          issues.push(page.pathname + ' links to ' + link.pathname + link.hash)
        }
      }
    }

    return { paths: urls.map((url) => url.pathname).sort(), issues }
  })
  expect(report.paths).toEqual(pages.sort())
  expect(report.issues).toEqual([])
})

test('serves every guide as Markdown in the index and full download', async ({ app, browser }) => {
  await app.open('/')
  const { pages, links, combined, missing } = await browser.evaluate(async () => {
    const get = async (path: string) => {
      const response = await fetch(path)
      if (!response.ok) {
        throw new Error(path + ' returned HTTP ' + response.status)
      }

      return response.text()
    }
    const [sitemap, index, full] = await Promise.all(
      ['/sitemap.xml', '/llms.txt', '/llms-full.txt'].map(get)
    )
    const xml = new DOMParser().parseFromString(sitemap, 'text/xml')
    const pages = Array.from(xml.querySelectorAll('loc'), (node) =>
      new URL(node.textContent!).pathname.replace(/\.html$/, '.md')
    ).filter((path) => path !== '/')
    const links = Array.from(index.matchAll(/\]\((\/[^)]+\.md)\)/g), (match) => match[1])
    const combined = Array.from(full.matchAll(/^url: (\/.+\.md)$/gm), (match) => match[1])
    const missing: string[] = []
    await Promise.all(
      pages.map(async (path) => {
        const page = (await get(path)).trim()
        if (!page.includes('url: ' + path + '\n') || !full.includes(page)) {
          missing.push(path)
        }
      })
    )

    return { pages: pages.sort(), links: links.sort(), combined: combined.sort(), missing }
  })
  expect(links).toEqual(pages)
  expect(combined).toEqual(pages)
  expect(missing).toEqual([])
})

test('navigation from home', async ({ app, screen, browser }) => {
  await app.open('/')

  await screen.getByRole('link', 'Start with Quick Start').tap({ timeout: 30_000 })
  await expect(browser).toHaveURL('/getting-started/quick-start.html')
})

test('keeps the docs preview and code sample aligned for every button variant', async ({
  app,
  screen,
  browser,
}) => {
  await app.open('/guides/button.html')
  await expect(screen.getByRole('button', 'Sign in with Apple')).toBeVisible({ timeout: 30000 })
  const labels = {
    signIn: 'Sign in with Apple',
    continue: 'Continue with Apple',
    signUp: 'Sign up with Apple',
  }
  for (const style of ['black', 'white', 'whiteOutline']) {
    await screen.getByRole('radio', style).tap()
    for (const [type, label] of Object.entries(labels)) {
      await screen.getByRole('radio', type).tap()
      await expect(screen.getByRole('button', label)).toBeVisible()
      const current = await browser.evaluate(() => {
        const button = document.querySelector<HTMLElement>('.apple-play__btn')!
        const svg = button.querySelector('svg')!

        return [
          button.style.backgroundColor,
          button.style.borderWidth,
          svg.getAttribute('width'),
          button.querySelector('path')?.getAttribute('fill') ?? null,
          document.querySelector('.apple-play__code code')?.textContent ?? null,
        ]
      })
      expect(current).toEqual([
        style === 'black' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)',
        style === 'whiteOutline' ? '1px' : '0px',
        '18',
        style === 'black' ? '#ffffff' : '#000000',
        `<AppleButton buttonStyle="${style}" buttonType="${type}" cornerRadius={8} height={48} onSuccess={handleCredential} />`,
      ])
    }
  }
})

test('updates the dimensions, label size and sample at both ends of the sliders', async ({
  app,
  browser,
  screen,
}) => {
  await app.open('/guides/button.html')
  await expect(screen.getByRole('button', 'Sign in with Apple')).toBeVisible()
  for (const [radius, height] of [
    [0, 40],
    [7, 51],
    [8, 52],
    [24, 64],
  ]) {
    const preview = await browser.evaluate(
      async ([radius, height]) => {
        const sliders = document.querySelectorAll<HTMLInputElement>('.apple-play__slider input')
        sliders.forEach((slider, index) => {
          slider.value = String([radius, height][index])
          slider.dispatchEvent(new Event('input', { bubbles: true }))
        })
        await Promise.resolve()
        const button = document.querySelector<HTMLElement>('.apple-play__btn')!

        return {
          radius: button.style.borderRadius,
          height: button.style.height,
          mark: button.querySelector('svg')?.getAttribute('width') ?? null,
          label: button.querySelector<HTMLElement>('span')?.style.fontSize ?? null,
          snippet: document.querySelector('.apple-play__code code')?.textContent ?? null,
        }
      },
      [radius, height]
    )
    expect(preview).toEqual({
      radius: radius + 'px',
      height: height + 'px',
      mark: String(Math.round(height * 0.38)),
      label: height < 52 ? '17px' : '19px',
      snippet: expect.stringContaining('cornerRadius={' + radius + '} height={' + height + '}'),
    })
  }
})

test('opens and closes the page actions repeatedly without dropping a menu item', async ({
  app,
  browser,
  screen,
}) => {
  await app.open('/intro.html')
  const toggle = screen.getByRole('button', 'Page actions')
  await expect(toggle).toBeVisible({ timeout: 30000 })
  for (const action of ['toggle', 'outside', 'escape']) {
    await toggle.tap()
    await expect(screen.getByRole('button', 'View as Markdown')).toBeVisible()
    const result = await browser.evaluate((action) => {
      const trigger = document.querySelector<HTMLButtonElement>('.chevron-wrapper')!
      const labels = Array.from(document.querySelectorAll('.dropdown-item'), (item) =>
        item.textContent?.trim()
      )
      if (action === 'escape') {
        trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      } else {
        ;(action === 'toggle' ? trigger : document.body).click()
      }

      return labels
    }, action)
    expect(result).toEqual([
      'Open in Grok',
      'View as Markdown',
      'Open in ChatGPT',
      'Open in Claude',
    ])
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  }
})
