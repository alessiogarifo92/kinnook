import { expect, test, type Page } from '@playwright/test'
import { shot, signIn, watchProblems } from './helpers.ts'

type Phone = { shared: unknown[]; copied: string[] }

/** Browsers under test have no share sheet and may refuse the clipboard: both are played here. */
async function openFamily(page: Page, { sheet = true, clipboard = true } = {}) {
  await page.addInitScript(
    ({ sheet, clipboard }) => {
      const phone: Phone = { shared: [], copied: [] }
      Object.assign(window, { phone })
      Object.defineProperty(navigator, 'share', {
        value: sheet ? async (data: unknown) => void phone.shared.push(data) : undefined,
      })
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (text: string) => {
            if (!clipboard) throw new DOMException('denied', 'NotAllowedError')
            phone.copied.push(text)
          },
        },
      })
    },
    { sheet, clipboard },
  )
  await signIn(page)
  await page.goto('/famiglia')
}
const phoneOf = (page: Page) => page.evaluate(() => (window as unknown as { phone: Phone }).phone)
const code = (page: Page) => page.getByRole('img', { name: /Codice QR/ })

test('a member shows the QR code of the app, sends it and copies it', async ({ page, baseURL }, testInfo) => {
  const problems = watchProblems(page)
  await openFamily(page)
  await expect(page.getByRole('link', { name: 'Condividi Kinnook' })).toBeVisible()
  await shot(page, testInfo, 'famiglia-condividi')
  await page.getByRole('link', { name: 'Condividi Kinnook' }).tap()
  await expect(code(page)).toBeVisible()
  await expect(page.getByRole('navigation')).toHaveCount(0)
  await shot(page, testInfo, 'condividi')

  await page.getByRole('button', { name: 'Condividi' }).tap()
  await page.getByRole('button', { name: 'Copia link' }).tap()
  await expect(page.getByRole('status')).toHaveText('Link copiato.')
  await shot(page, testInfo, 'condividi-copiato')
  expect(await phoneOf(page)).toEqual({
    shared: [{ title: 'Kinnook', text: 'Kinnook, l’app gratuita per organizzare la famiglia:', url: `${baseURL}/` }],
    copied: [`${baseURL}/`],
  })

  // The back button of the phone closes it too.
  await page.goBack()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Famiglia')
  problems.expectNone()
})

for (const [name, width, height] of [
  ['verticale', 390, 780],
  ['piccolo', 320, 568],
  ['orizzontale', 844, 390],
  ['orizzontale-piccolo', 568, 320],
  ['computer', 1440, 900],
] as const) {
  test(`the QR code and its buttons fit, also when the copy is refused: ${name}`, async ({ page, baseURL }, testInfo) => {
    const address = page.locator('.share-address')
    await page.setViewportSize({ width, height })
    await openFamily(page, { clipboard: false })
    await page.getByRole('link', { name: 'Condividi Kinnook' }).tap()
    await expectFits(page, width, height)
    await shot(page, testInfo, `condividi-${name}`)
    const before = await code(page).boundingBox()

    await page.getByRole('button', { name: 'Copia link' }).tap()
    await expect(page.getByRole('status')).toContainText('Non riesco a copiarlo da solo')
    await expect(address).toHaveText(baseURL!)
    // As long as a real one.
    await address.evaluate((el) => (el.textContent = 'https://kinnook.nome-di-account.workers.dev'))
    await expectFits(page, width, height)
    await shot(page, testInfo, `condividi-${name}-copia-rifiutata`)

    if (width < height) expect(await code(page).boundingBox()).toEqual(before)

    // One tap selects the whole address.
    expect(await address.evaluate((el) => getComputedStyle(el).userSelect || getComputedStyle(el).webkitUserSelect)).toBe('all')
  })
}

test('without a share sheet the main button copies', async ({ page }, testInfo) => {
  await openFamily(page, { sheet: false })
  await page.getByRole('link', { name: 'Condividi Kinnook' }).tap()
  await expect(page.getByRole('button')).toHaveText(['Copia link'])
  await shot(page, testInfo, 'condividi-senza-menu')
  await page.getByRole('button', { name: 'Copia link' }).tap()
  await expect(page.getByRole('status')).toHaveText('Link copiato.')
})

/** Everything is on screen without scrolling, nothing overlaps, and the code is a square large enough to scan. */
async function expectFits(page: Page, width: number, height: number) {
  await page.evaluate(() => document.fonts.ready)
  const parts = [
    page.getByRole('link', { name: 'Chiudi' }),
    page.getByRole('heading', { level: 1 }),
    code(page),
    page.locator('.share-text'),
    ...(await page.getByRole('button').all()),
  ]
  const boxes = await Promise.all(parts.map(async (part) => (await part.boundingBox())!))
  for (const [i, a] of boxes.entries()) {
    expect(a.x).toBeGreaterThanOrEqual(0)
    expect(a.y).toBeGreaterThanOrEqual(0)
    expect(a.x + a.width).toBeLessThanOrEqual(width)
    expect(a.y + a.height).toBeLessThanOrEqual(height)
    for (const b of boxes.slice(i + 1)) {
      const apart = a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1 || a.y + a.height <= b.y + 1 || b.y + b.height <= a.y + 1
      expect(apart, JSON.stringify([a, b])).toBe(true)
    }
  }
  const qr = boxes[2]!
  expect(qr.width).toBeGreaterThanOrEqual(180)
  expect(Math.abs(qr.width - qr.height)).toBeLessThan(1)
}
