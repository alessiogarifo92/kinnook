import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { chromium, expect, test, type Page } from '@playwright/test'
import { shot, signIn, watchProblems } from './helpers.ts'

// Playwright sees service workers and the install checks only in Chromium. An iPhone is checked by hand (docs/deploy.md).
test.beforeEach(({ browserName }) => test.skip(browserName !== 'chromium', 'only in Chromium'))

/** The worker controls the page and has its files. */
const installed = (page: Page) => page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated')
const shells = (page: Page) => page.evaluate(async () => (await caches.keys()).filter((name) => name.startsWith('kinnook-shell-')))

test('Chromium finds nothing against installing the app', async ({ baseURL }, testInfo) => {
  test.skip(testInfo.project.name !== 'pixel', 'the same browser again')
  // A default context is incognito, where nothing can be installed.
  const profile = await mkdtemp(join(tmpdir(), 'kinnook-'))
  const context = await chromium.launchPersistentContext(profile, { baseURL: baseURL! })
  try {
    const page = context.pages()[0]!
    await page.goto('/')
    const cdp = await context.newCDPSession(page)
    await expect.poll(async () => (await cdp.send('Page.getInstallabilityErrors')).installabilityErrors).toEqual([])
    const { errors, data } = await cdp.send('Page.getAppManifest')
    expect(errors).toEqual([])
    expect(JSON.parse(data!)).toMatchObject({ id: '/', scope: '/', start_url: '/', icons: expect.arrayContaining([expect.objectContaining({ purpose: 'maskable' })]) })
  } finally {
    await context.close()
    await rm(profile, { recursive: true, force: true })
  }
})

test('opens without a connection, on every address, with what the phone knows', async ({ page }, testInfo) => {
  const problems = watchProblems(page)
  await signIn(page)
  await page.goto('/spesa/nuovo')
  await page.getByLabel('Prodotto').fill('Latte')
  await page.getByRole('button', { name: 'Aggiungi alla lista' }).tap()
  await page.goto('/')
  await expect(page.getByText('1 cosa da comprare')).toBeVisible()
  await installed(page)
  problems.expectNone()

  await page.context().setOffline(true)
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('Sei senza connessione')
  await expect(page.getByText('1 cosa da comprare')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const fonts = await page.evaluate(() => [...document.fonts].map(({ status }) => status))
  expect(fonts.filter((status) => status === 'loaded')).toHaveLength(4)
  expect(fonts).not.toContain('error')
  await shot(page, testInfo, 'oggi-offline')
  // The saved page keeps the policy of public/_headers.
  expect(await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<p id="probe" style="color: rgb(1, 2, 3)">x</p>')
    return getComputedStyle(document.querySelector('#probe')!).color
  })).not.toBe('rgb(1, 2, 3)')

  await page.goto('/spesa')
  await expect(page.getByRole('checkbox', { name: 'Latte' })).toBeVisible()

  // Back by itself.
  await page.goto('/')
  await expect(page.getByRole('alert')).toBeVisible()
  await page.context().setOffline(false)
  await expect(page.getByText('Nessun impegno.')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('the worker is always revalidated, and never keeps an answer of the API', async ({ page, request }) => {
  const res = await request.get('/sw.js')
  expect(res.headers()['cache-control']).toBe('no-cache')
  expect(res.headers()['content-type']).toContain('javascript')

  await signIn(page)
  await page.goto('/')
  await installed(page)
  await page.reload()
  await expect(page.getByText('Nessun impegno.')).toBeVisible()
  const saved = await page.evaluate(async () => {
    const all = await Promise.all((await caches.keys()).map(async (name) => (await caches.open(name)).keys()))
    return all.flat().map(({ url }) => new URL(url).pathname)
  })
  const used = [...(await (await request.get('/')).text()).matchAll(/"(\/assets\/[^"]+)"/g)].map(([, file]) => file)
  expect(used).toHaveLength(2)
  expect(saved).toEqual(expect.arrayContaining(['/', ...used]))
  expect(saved.filter((path) => path !== '/' && !path.startsWith('/assets/'))).toEqual([])
})

test('a second deploy reaches an app that stays open, and one that opens offline', async ({ page }) => {
  const site = await deployableSite()
  try {
    await page.goto(site.url)
    await installed(page)
    const [first] = await shells(page)

    await site.deployAgain()
    // The app comes back to the front.
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect.poll(() => shells(page)).not.toContain(first)
    expect(await shells(page)).toHaveLength(1)
    // Nothing moves under the user until the next change of screen.
    await expect(page.locator('meta[name="deploy"]')).toHaveCount(0)
    await page.getByRole('button', { name: 'Ho un invito' }).tap()
    await expect(page).toHaveURL(/\/entra$/)
    await expect(page.locator('meta[name="deploy"]')).toHaveCount(1)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Entra')

    await page.context().setOffline(true)
    await page.goto(site.url)
    await expect(page.locator('meta[name="deploy"]')).toHaveCount(1)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Kinnook')
  } finally {
    await page.context().setOffline(false)
    await site.close()
  }
})

/** Serves the build under test to a device that is not signed in, then a second build with another script. */
async function deployableSite() {
  const dir = 'dist/client'
  const types: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' }
  const script = /"\/assets\/(index-[\w-]+)\.js"/.exec(await readFile(join(dir, 'index.html'), 'utf8'))![1]!
  let second = false

  async function read(path: string) {
    const text = async (file: string) => (await readFile(join(dir, file), 'utf8')).replaceAll(script, second ? 'index-second' : script)
    if (path === '/sw.js') return second ? (await text('sw.js')).replace(/"version":\s*"\w+"/, '"version":"second"') : text('sw.js')
    if (extname(path) === '') return second ? (await text('index.html')).replace('<head>', '<head><meta name="deploy" content="second">') : text('index.html')
    return readFile(join(dir, second ? path.replace('index-second', script) : path))
  }
  const server = createServer((req, res) => {
    const path = new URL(req.url!, 'http://localhost').pathname
    if (path.startsWith('/api/')) {
      res.writeHead(401, { 'Content-Type': 'application/json' }).end('{"error":"signed_out"}')
      return
    }
    read(path).then(
      (body) => res.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'text/html', 'Cache-Control': 'no-cache' }).end(body),
      () => res.writeHead(404).end(),
    )
  })
  await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve))
  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}/`,
    deployAgain: async () => void (second = true),
    close: () => new Promise<void>((resolve) => {
      server.close(() => resolve())
      server.closeAllConnections()
    }),
  }
}
