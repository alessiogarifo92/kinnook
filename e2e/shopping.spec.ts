import { expect, test, type Browser, type Page, type TestInfo } from '@playwright/test'
import { shot, signIn, watchProblems } from './helpers.ts'

const row = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name })
const box = (page: Page, name: string) => page.getByRole('checkbox', { name })

async function add(page: Page, name: string, { qty = '', aisle = '' } = {}) {
  await page.getByLabel('Prodotto').fill(name)
  if (qty) await page.getByLabel('Quantità (facoltativa)').fill(qty)
  if (aisle) await page.getByRole('button', { name: aisle }).tap()
  await page.getByRole('button', { name: 'Aggiungi alla lista' }).tap()
  await expect(page.getByRole('status')).toHaveText(`${name} è in lista.`)
}

/** A second phone of the same member, with its own storage. */
async function secondPhone(page: Page, browser: Browser, testInfo: TestInfo) {
  const context = await browser.newContext({ ...testInfo.project.use, storageState: await page.context().storageState() })
  const phone = await context.newPage()
  await phone.goto('/spesa')
  return phone
}

test('add, check off, undo and delete, seen on another phone within 5 seconds', async ({ page, browser }, testInfo) => {
  const problems = watchProblems(page)
  await signIn(page)
  await page.goto('/spesa')
  await expect(page.getByRole('heading', { name: 'La lista è vuota' })).toBeVisible()
  await shot(page, testInfo, 'spesa-vuota')

  await page.getByRole('button', { name: 'Aggiungi prodotto' }).tap()
  await page.getByLabel('Prodotto').fill('Pomodori')
  await page.getByLabel('Quantità (facoltativa)').fill('1 kg')
  await page.getByRole('button', { name: 'Frutta e verdura' }).tap()
  await shot(page, testInfo, 'spesa-nuovo')
  await page.getByRole('button', { name: 'Aggiungi alla lista' }).tap()
  await add(page, 'Latte', { qty: '2 litri', aisle: 'Latte e uova' })
  await add(page, 'Pane')
  await shot(page, testInfo, 'spesa-aggiunto')

  const phone = await secondPhone(page, browser, testInfo)
  const seen = { timeout: 5000 }
  await expect(phone.getByRole('heading', { name: '3 da comprare' })).toBeVisible()
  await add(page, 'Detersivo piatti', { qty: '1', aisle: 'Casa e pulizia' })
  await expect(row(phone, 'Detersivo piatti')).toBeVisible(seen)

  await page.getByRole('link', { name: 'Indietro' }).tap()
  await shot(page, testInfo, 'spesa-lista')
  await box(page, 'Latte').tap()
  await expect(page.getByRole('heading', { name: '3 da comprare' })).toBeVisible()
  await expect(box(phone, 'Latte')).toBeChecked(seen)
  await expect(page.getByRole('heading', { name: 'Già presi' })).toBeVisible()
  await shot(page, testInfo, 'spesa-presi')
  await box(phone, 'Latte').tap()
  await expect(box(page, 'Latte')).not.toBeChecked(seen)

  await page.getByRole('button', { name: 'Togli Pane' }).tap()
  await expect(row(phone, 'Pane')).toHaveCount(0, seen)
  await shot(page, testInfo, 'spesa-tolto')
  await page.getByRole('button', { name: 'Annulla' }).tap()
  await expect(row(phone, 'Pane')).toBeVisible(seen)

  await phone.context().close()
  problems.expectNone()
})

test('offline: the list opens, changes wait, and reach the other phone afterwards', async ({ page, browser, browserName }, testInfo) => {
  await signIn(page)
  await page.goto('/spesa/nuovo')
  await add(page, 'Latte')
  await add(page, 'Pane')
  await add(page, 'Uova')
  const phone = await secondPhone(page, browser, testInfo)
  await expect(phone.getByRole('listitem')).toHaveCount(3)
  await page.getByRole('link', { name: 'Indietro' }).tap()
  await expect(page.getByRole('listitem')).toHaveCount(3)

  // Without the service worker (playwright.config.ts) the page itself must load: only the API is cut for the reload.
  if (browserName === 'chromium') {
    await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated')
    await page.context().setOffline(true)
  } else {
    await page.route('**/api/**', (route) => route.abort('internetdisconnected'))
  }
  await page.reload()
  await expect(page.getByRole('alert')).toContainText('senza connessione')
  await expect(page.getByRole('listitem')).toHaveCount(3)
  await page.context().setOffline(true)
  await page.unroute('**/api/**')

  await box(page, 'Latte').tap()
  await page.getByRole('button', { name: 'Togli Pane' }).tap()
  await page.getByRole('button', { name: 'Aggiungi prodotto' }).tap()
  await add(page, 'Basilico', { qty: '1 mazzo' })
  await page.getByRole('link', { name: 'Indietro' }).tap()
  await expect(page.getByRole('heading', { name: '2 da comprare' })).toBeVisible()
  await shot(page, testInfo, 'spesa-offline')

  // Meanwhile the other phone deletes what was checked off here: deleting wins.
  await phone.getByRole('button', { name: 'Togli Latte' }).tap()
  await expect(row(phone, 'Pane')).toBeVisible()

  // The waiting changes leave from any screen.
  await page.getByRole('link', { name: 'Oggi' }).tap()
  await page.context().setOffline(false)
  await expect(row(phone, 'Basilico')).toBeVisible({ timeout: 8000 })
  await expect(phone.getByRole('listitem')).toHaveText([/^Uova/, /^Basilico/])
  await page.getByRole('link', { name: 'Spesa', exact: true }).tap()
  await expect(page.getByRole('listitem')).toHaveText([/^Uova/, /^Basilico/])
  await expect(page.getByRole('alert')).toHaveCount(0)
  await phone.context().close()
})

test('nothing is asked while the app is hidden', async ({ page }) => {
  await signIn(page)
  await page.goto('/spesa')
  await expect(page.getByRole('heading', { name: 'La lista è vuota' })).toBeVisible()
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  let calls = 0
  page.on('request', (request) => void (request.url().endsWith('/api/items') && calls++))
  await page.waitForTimeout(4000)
  expect(calls).toBe(0)
})

test('a window left open follows the phone to another family and forgets the old list', async ({ page }) => {
  await signIn(page)
  await page.goto('/spesa/nuovo')
  await add(page, 'Latte')
  await page.getByRole('link', { name: 'Indietro' }).tap()
  await expect(page.getByRole('listitem')).toHaveCount(1)
  const lists = () => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('kinnook.items.')))
  const before = await lists()
  expect(before).toHaveLength(1)

  // As if another window had joined it: only the cookie changes here.
  await signIn(page, { family: 'Bianchi', member: 'Paolo' })
  await expect(page.getByRole('heading', { name: 'La lista è vuota' })).toBeVisible({ timeout: 8000 })
  await expect.poll(lists).toHaveLength(1)
  expect(await lists()).not.toEqual(before)
})

test('logging out warns about changes that cannot be sent', async ({ page }, testInfo) => {
  await signIn(page)
  await page.goto('/spesa/nuovo')
  const refuse = { status: 500, json: { error: 'internal_error' } }
  await page.route('**/api/items', (route) => (route.request().method() === 'POST' ? route.fulfill(refuse) : route.continue()))
  await add(page, 'Latte')
  await expect(page.getByRole('alert')).toContainText('non sono ancora partite')
  await page.goto('/famiglia')
  await page.getByRole('button', { name: 'Esci da questo telefono' }).tap()
  await expect(page.getByText('modifiche alla lista della spesa')).toBeVisible()
  await shot(page, testInfo, 'esci-modifiche')
  await page.getByRole('button', { name: 'Sì, esci' }).tap()
  await expect(page.getByRole('button', { name: 'Ho un invito' })).toBeVisible()
})

test('states and long texts on a 320px phone', async ({ page }, testInfo) => {
  await signIn(page)
  await page.setViewportSize({ width: 320, height: 568 })
  let answer: { status: number; json: unknown } | null = null
  // No answer at all until there is one.
  await page.route('**/api/items', (route) => (answer ? route.fulfill(answer) : undefined))
  await page.goto('/spesa')
  await expect(page.getByRole('status')).toHaveText('Un momento…')
  await shot(page, testInfo, 'spesa-attesa')

  answer = { status: 500, json: { error: 'internal_error' } }
  await page.reload()
  await expect(page.getByRole('alert')).toContainText('non si aggiorna')
  await expect(page.getByRole('heading', { name: 'La lista non è ancora arrivata' })).toBeVisible()
  await shot(page, testInfo, 'spesa-errore')

  const item = { qty: null, aisle: null, done: false, updatedAt: '2026-01-01T10:00:00.000Z' }
  answer = {
    status: 200,
    json: [
      { ...item, id: 'a', name: 'Precipitevolissimevolmente'.repeat(3).slice(0, 80), qty: 'x'.repeat(30) },
      { ...item, id: 'b', name: 'Pane integrale a lievitazione naturale con semi di girasole, zucca e lino, tagliato', qty: '2 confezioni da mezzo chilo', aisle: 'bakery' },
      { ...item, id: 'c', name: 'Sale', done: true },
    ],
  }
  await expect(page.getByRole('heading', { name: '2 da comprare' })).toBeVisible()
  for (const name of ['testi-lunghi', 'nuovo-320']) {
    if (name === 'nuovo-320') await page.getByRole('button', { name: 'Aggiungi prodotto' }).tap()
    expect(await page.locator('.sheet-content').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    for (const button of await page.locator('.sheet').getByRole('button').all()) {
      const { width, height } = (await button.boundingBox())!
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(44)
    }
    await shot(page, testInfo, `spesa-${name}`)
  }
})
