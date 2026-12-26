import { expect, test } from '@playwright/test'
import { shot, signIn, watchProblems } from './helpers.ts'

const sections = [
  { path: '/', label: 'Oggi', color: '#33415c' },
  { path: '/agenda', label: 'Agenda', color: '#0b6e69' },
  { path: '/spesa', label: 'Spesa', color: '#3f6b1f' },
  { path: '/conti', label: 'Conti', color: '#7a2e6e' },
  { path: '/ricette', label: 'Ricette', color: '#a63d1f' },
]

test('the tab bar opens every section', async ({ page }, testInfo) => {
  const problems = watchProblems(page)
  await signIn(page)
  await page.goto('/')
  for (const { path, label, color } of sections) {
    await page.getByRole('link', { name: label }).tap()
    await expect(page).toHaveURL(path)
    await expect(page).toHaveTitle(`${label} · Kinnook`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(label)
    if (label !== 'Agenda') {
      const empty = { Spesa: 'La lista è vuota', Conti: 'Nessuna spesa', Ricette: 'Nessuna ricetta' }[label] ?? 'Sezione in arrivo'
      await expect(page.getByText(empty)).toBeVisible()
    }
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', color)
    await expect(page.locator('.app')).toHaveCSS('background-color', rgb(color))
    await shot(page, testInfo, label.toLowerCase())
  }
  problems.expectNone()
})

test('a section address opens directly', async ({ page }) => {
  await signIn(page)
  await page.goto('/ricette')
  await expect(page.getByRole('link', { name: 'Ricette' })).toHaveAttribute('aria-current', 'page')
})

for (const width of [320, 390]) {
  test(`the frame fits a ${width}px screen`, async ({ page }) => {
    await signIn(page)
    await page.setViewportSize({ width, height: 568 })
    await page.goto('/pagina-inesistente')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pagina non trovata')

    const overflow = await page.evaluate(() => {
      const { scrollWidth, scrollHeight } = document.documentElement
      return { x: scrollWidth - innerWidth, y: scrollHeight - innerHeight }
    })
    expect(overflow).toEqual({ x: 0, y: 0 })

    const button = (await page.getByRole('button').boundingBox())!
    const tabBar = (await page.getByRole('navigation').boundingBox())!
    expect(button.y + button.height).toBeLessThanOrEqual(tabBar.y)
    expect(tabBar.y + tabBar.height).toBeLessThanOrEqual(568)
    for (const link of await page.getByRole('link').all()) {
      const box = (await link.boundingBox())!
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
      expect(await link.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    }
  })
}

test('the self-hosted fonts load', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => document.fonts.ready)
  const loaded = await page.evaluate(() =>
    [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replaceAll('"', '')),
  )
  expect(new Set(loaded)).toEqual(new Set(['Gabarito', 'Atkinson Hyperlegible']))
})

test('a deploy is visible at once: revalidated HTML, hashed assets', async ({ request }) => {
  for (const path of ['/', '/spesa']) {
    const res = await request.get(path)
    expect(res.headers()['cache-control']).toBe('no-cache')
    expect(await res.text()).toMatch(/src="\/assets\/index-[\w-]{8,}\.js"/)
  }
})

test('every page is served with the security headers', async ({ request }) => {
  for (const path of ['/', '/entra', '/manifest.webmanifest']) {
    const headers = (await request.get(path)).headers()
    expect(headers['content-security-policy']).toContain("default-src 'self'")
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'")
    expect(headers['referrer-policy']).toBe('no-referrer')
    expect(headers['x-content-type-options']).toBe('nosniff')
    expect(headers['strict-transport-security']).toContain('max-age=')
  }
})

test('the browser enforces the Content-Security-Policy', async ({ page }) => {
  await page.goto('/')
  const color = await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<p id="probe" style="color: rgb(1, 2, 3)">x</p>')
    return getComputedStyle(document.querySelector('#probe')!).color
  })
  expect(color).not.toBe('rgb(1, 2, 3)')
})

test('a refused style is a problem, except the one of a WebKit screenshot', async ({ page }, testInfo) => {
  const { problems, expectNone } = watchProblems(page)
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Ho un invito' })).toBeVisible()
  await shot(page, testInfo, 'stile-rifiutato')
  expectNone()
  await page.evaluate(() => document.head.insertAdjacentHTML('beforeend', '<style>p { color: red }</style>'))
  await expect.poll(() => problems.join()).toContain('Content Security Policy')
})

test('the manifest and its icons are served', async ({ page, request }) => {
  await page.goto('/')
  const href = await page.locator('link[rel="manifest"]').getAttribute('href')
  const manifest = await (await request.get(href!)).json()
  expect(manifest).toMatchObject({ name: 'Kinnook', display: 'standalone', start_url: '/' })

  const touchIcon = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href')
  for (const src of [touchIcon!, ...manifest.icons.map((icon: { src: string }) => icon.src)]) {
    expect((await request.get(src)).headers()['content-type']).toBe('image/png')
  }
})

test('the API and the database answer', async ({ request }) => {
  const res = await request.get('/api/health')
  expect(res.status()).toBe(200)
  expect(await res.json()).toEqual({ status: 'ok' })
})

function rgb(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return `rgb(${r}, ${g}, ${b})`
}
