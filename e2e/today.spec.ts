import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { shot, signIn, watchProblems } from './helpers.ts'

const headers = { Origin: `http://localhost:${process.env.E2E_PORT || 4173}` }
const romeToday = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' })
const rows = (page: Page) => page.getByRole('main').getByRole('link')
const headings = (page: Page) => page.getByRole('main').getByRole('heading', { level: 2 })
const ready = (page: Page) => expect(page.getByText('Un momento…')).toHaveCount(0)

async function post(from: APIRequestContext, path: string, data: Record<string, unknown>) {
  const res = await from.post(`/api/${path}`, { headers, data: { id: crypto.randomUUID(), ...data } })
  expect(res.status(), path).toBe(204)
}

/** Somebody joins from their own phone. Returns their id. */
async function join(page: Page, playwright: typeof import('@playwright/test'), baseURL: string, name: string) {
  const { token } = await (await page.request.post('/api/invites', { headers, data: {} })).json()
  const phone = await playwright.request.newContext({ baseURL })
  expect((await phone.post('/api/join', { headers: { ...headers, 'CF-Connecting-IP': crypto.randomUUID() }, data: { token, name } })).ok()).toBe(true)
  const { member } = await (await phone.get('/api/me')).json()
  return member.id as string
}

async function self(page: Page) {
  return (await (await page.request.get('/api/me')).json()).member.id as string
}

const event = { date: romeToday(), repeat: null, repeatUntil: null }
const recipe = { title: 'Pasta alla Norma', servings: 4, steps: '', ingredients: [] }

test('an empty day, then a full one, and every row opens its section', async ({ page, playwright, baseURL }, testInfo) => {
  const problems = watchProblems(page)
  await signIn(page)
  await page.goto('/')
  await expect(page.getByText('Nessun impegno.')).toBeVisible()
  await expect(rows(page)).toHaveText([/^Niente da comprare/, /^Sei in pari/])
  await expect(headings(page).last()).toHaveText('Spesa e conti')
  await shot(page, testInfo, 'oggi-vuoto')

  const marta = await self(page)
  const paolo = await join(page, playwright as never, baseURL!, 'Paolo')
  const luca = await join(page, playwright as never, baseURL!, 'Luca')
  for (const [time, title, memberIds] of [
    ['09:30', 'Mercato', [marta]], ['12:45', 'Dentista', [paolo]], ['15:30', 'Calcio, campo sud', [luca]], ['20:00', 'Cena dai nonni', [marta, paolo, luca]],
  ] as const) await post(page.request, 'events', { ...event, time, title, memberIds })
  for (const name of ['Pomodori', 'Basilico', 'Latte', 'Uova', 'Pane', 'Detersivo piatti']) {
    await post(page.request, 'items', { name, qty: null, aisle: null, at: new Date().toISOString() })
  }
  await post(page.request, 'expenses', {
    title: 'Supermercato', amountCents: 4900, category: 'groceries', paidBy: paolo, date: romeToday(),
    shares: [{ memberId: marta, cents: 2450 }, { memberId: paolo, cents: 2450 }],
  })
  await page.reload()
  await ready(page)
  const expected = [/^09:30\s*Mercato\s*Marta/, /^12:45/, /^15:30/, /Tutti$/, /^6 cose da comprare/, /^Devi €\s24,50 a Paolo/]
  await expect(rows(page)).toHaveText(expected)
  await expect(headings(page).last()).toHaveText('Da non dimenticare')
  await shot(page, testInfo, 'oggi-senza-ricetta')

  await post(page.request, 'recipes', recipe)
  await page.reload()
  await ready(page)
  await expect(rows(page)).toHaveText([...expected, /^Pasta alla Norma\s*Apri ricetta$/])
  await expect(headings(page)).toHaveText([/./, 'Da non dimenticare', 'Idea per oggi'])
  for (const [action, color] of [['Apri spesa', 'rgb(63, 107, 31)'], ['Apri conti', 'rgb(122, 46, 110)'], ['Apri ricetta', 'rgb(166, 61, 31)']] as const) {
    await expect(page.getByText(action)).toHaveCSS('color', color)
    await expect(page.getByText(action)).toHaveCSS('font-weight', '700')
    await expect(rows(page).filter({ hasText: action }).locator('svg')).toHaveCSS('color', color)
  }
  await shot(page, testInfo, 'oggi-pieno')
  await rows(page).last().scrollIntoViewIfNeeded()
  await shot(page, testInfo, 'oggi-pieno-fine')

  for (const [name, title] of [[/Dentista/, 'Evento'], [/Apri spesa/, 'Spesa'], [/Apri conti/, 'Conti'], [/Apri ricetta/, 'Pasta alla Norma']] as const) {
    await rows(page).filter({ hasText: name }).tap()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
    await page.goBack()
  }
  await page.getByRole('button', { name: 'Aggiungi evento' }).tap()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nuovo evento')
  problems.expectNone()
})

test('no line above the button when everything fits', async ({ page }) => {
  await signIn(page)
  const content = page.locator('.sheet-content')
  for (const height of [839, 740, 741, 742, 743]) {
    await page.setViewportSize({ width: 412, height })
    await page.goto('/')
    await ready(page)
    await expect(page.getByText('Sei in pari')).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const { x, y, width, height: tall } = (await content.boundingBox())!
    // Where the paper layer is opaque: the shadow under it must not show at all.
    const clip = { x: x - 1, y: y + tall - 12, width: width + 2, height: 14 }
    const shown = await page.screenshot({ clip })
    // Two frames, or the picture without the shadow is sometimes taken before the browser has finished drawing the edge again.
    await content.evaluate((el) => {
      el.style.background = 'none'
      return new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)))
    })
    expect(shown.equals(await page.screenshot({ clip })), `height ${height}`).toBe(true)
  }
})

test('waiting, failing and trying again', async ({ page }, testInfo) => {
  await signIn(page)
  let answers = false
  await page.context().route(/\/api\/(events|items|balances|recipes)/, (route) => (answers ? route.continue() : undefined))
  await page.goto('/')
  await expect(page.getByRole('status')).toHaveCount(2)
  await shot(page, testInfo, 'oggi-attesa')

  await page.context().unrouteAll({ behavior: 'ignoreErrors' })
  await page.context().route(/\/api\/(events|balances)/, (route) =>
    answers ? route.continue() : route.fulfill({ status: 500, json: { error: 'internal_error' } }))
  await page.reload()
  await expect(page.getByRole('alert')).toContainText('Qualcosa non ha funzionato')
  await expect(rows(page)).toHaveText([/^Niente da comprare/])
  await shot(page, testInfo, 'oggi-errore')
  answers = true
  await page.getByRole('button', { name: 'Riprova' }).tap()
  await expect(page.getByText('Nessun impegno.')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('long texts fit narrow phones', async ({ page, playwright, baseURL }, testInfo) => {
  const long = 'Precipitevolissimevolmente'.repeat(4)
  await signIn(page, { member: long.slice(0, 40) })
  const marta = await self(page)
  const other = await join(page, playwright as never, baseURL!, long.slice(26, 66))
  await post(page.request, 'events', { ...event, time: '09:30', title: long.slice(0, 100), memberIds: [other] })
  await post(page.request, 'events', { ...event, time: null, title: 'Riunione di condominio con tutti i vicini della scala B', memberIds: [marta, other] })
  await post(page.request, 'expenses', {
    title: 'Casa', amountCents: 99_999_99, category: 'other', paidBy: other, date: romeToday(), shares: [{ memberId: marta, cents: 99_999_99 }],
  })
  await post(page.request, 'recipes', { ...recipe, title: long.slice(0, 80) })
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 568 })
    await page.goto('/')
    await expect(rows(page)).toHaveCount(5)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    expect(await page.locator('.sheet-content').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    for (const height of await rows(page).evaluateAll((all) => all.map((el) => el.getBoundingClientRect().height))) {
      expect(height).toBeGreaterThanOrEqual(58)
    }
    await shot(page, testInfo, `oggi-lungo-${width}`)
    await rows(page).last().scrollIntoViewIfNeeded()
    await shot(page, testInfo, `oggi-lungo-${width}-fine`)
  }
})
