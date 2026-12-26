import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { shot, signIn, watchProblems } from './helpers.ts'

const headers = { Origin: `http://localhost:${process.env.E2E_PORT || 4173}` }
const tap = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true }).tap()
const tapIn = (page: Page, group: string, name: string) => page.getByRole('group', { name: group }).getByRole('button', { name }).tap()
const debt = (page: Page, text: string | RegExp) => expect(page.getByRole('heading', { level: 2, name: text })).toBeVisible()

type Playwright = { request: { newContext: (options: { baseURL: string }) => Promise<APIRequestContext> } }

/** Somebody joins from their own phone, which is returned. */
async function join(page: Page, playwright: Playwright, baseURL: string, name: string) {
  const { token } = await (await page.request.post('/api/invites', { headers, data: {} })).json()
  const phone = await playwright.request.newContext({ baseURL })
  const res = await phone.post('/api/join', { headers: { ...headers, 'CF-Connecting-IP': crypto.randomUUID() }, data: { token, name } })
  expect(res.ok()).toBe(true)
  const { member } = await (await phone.get('/api/me')).json()
  return { phone, id: member.id as string }
}

async function addExpense(from: APIRequestContext, expense: Record<string, unknown>) {
  const data = { id: crypto.randomUUID(), category: 'other', date: '2026-12-01', ...expense }
  expect((await from.post('/api/expenses', { headers, data })).status()).toBe(204)
}

test('add, change and delete expenses, and settle up', async ({ page, playwright, baseURL }, testInfo) => {
  await signIn(page)
  const { phone } = await join(page, playwright, baseURL!, 'Paolo')
  await page.goto('/conti')
  await expect(page.getByText('Nessuna spesa')).toBeVisible()
  await shot(page, testInfo, 'conti-vuoti')

  await tap(page, 'Aggiungi spesa')
  await tap(page, 'Salva spesa')
  await expect(page.getByRole('alert')).toContainText('Scrivi quanto')
  // From here: the browser reports the refusal above as an error.
  const problems = watchProblems(page)
  await page.getByLabel('Quanto (€)').fill('62,31')
  await page.getByLabel('Che cosa').fill('Supermercato')
  await tapIn(page, 'Categoria', 'Alimentari')
  await tapIn(page, 'Chi ha pagato', 'Paolo')
  await page.getByLabel('Quanto (€)').scrollIntoViewIfNeeded()
  await shot(page, testInfo, 'conti-nuova-spesa')
  await page.getByText('a testa').scrollIntoViewIfNeeded()
  await shot(page, testInfo, 'conti-nuova-spesa-divisione')
  // Two taps in a row add one expense.
  await page.getByRole('button', { name: 'Salva spesa' }).dblclick()
  await debt(page, 'Devi € 31,16 a Paolo')
  await expect(page.getByRole('listitem')).toHaveCount(1)

  // Different shares.
  await tap(page, 'Aggiungi spesa')
  await page.getByLabel('Quanto (€)').fill('20')
  await page.getByLabel('Che cosa').fill('Farmacia')
  await tapIn(page, 'Categoria', 'Salute')
  await tapIn(page, 'Come si divide', 'In parti diverse')
  await page.getByLabel('Marta').fill('13,34')
  await expect(page.getByText('Le parti superano il totale di € 3,34.')).toBeVisible()
  await page.getByLabel('Paolo').fill('6,66')
  await expect(page.getByText('Le parti fanno il totale.')).toBeVisible()
  await page.getByText('Le parti fanno il totale.').scrollIntoViewIfNeeded()
  await shot(page, testInfo, 'conti-parti-diverse')
  await tap(page, 'Salva spesa')
  await debt(page, 'Devi € 24,50 a Paolo')
  await expect(page.getByRole('listitem')).toHaveCount(2)
  await shot(page, testInfo, 'conti-devi')

  await page.getByRole('link', { name: /Supermercato/ }).tap()
  await expect(page.getByText('Diviso così')).toBeVisible()
  await shot(page, testInfo, 'conti-spesa')
  await tap(page, 'Modifica')
  await page.getByLabel('Quanto (€)').fill('1.062,31')
  await tap(page, 'Salva spesa')
  await debt(page, 'Devi € 524,50 a Paolo')

  await tap(page, /^Segna come saldato/)
  await debt(page, 'Hai dato € 524,50 a Paolo?')
  await shot(page, testInfo, 'conti-salda')
  await page.getByRole('button', { name: 'Sì, segna come saldato' }).dblclick()
  await debt(page, 'Sei in pari')
  await expect(page.getByRole('listitem')).toHaveCount(3)
  await shot(page, testInfo, 'conti-in-pari')

  // Paolo sees the same.
  expect((await (await phone.get('/api/balances')).json()).transfers).toEqual([])

  await page.getByRole('link', { name: /Pagamento di Marta/ }).tap()
  await shot(page, testInfo, 'conti-pagamento')
  await tap(page, 'Annulla pagamento')
  await tap(page, 'Sì, annulla')
  await debt(page, 'Devi € 524,50 a Paolo')
  await page.getByRole('link', { name: /Supermercato/ }).tap()
  await tap(page, 'Elimina')
  await shot(page, testInfo, 'conti-elimina')
  await tap(page, 'Sì, elimina')
  await debt(page, 'Paolo ti deve € 6,66')

  problems.expectNone()
  await phone.dispose()
})

test('a change made on another phone in the meantime is not undone', async ({ page, playwright, baseURL }, testInfo) => {
  await signIn(page)
  const paolo = await join(page, playwright, baseURL!, 'Paolo')
  const id = crypto.randomUUID()
  const shares = [{ memberId: paolo.id, cents: 1000 }]
  await addExpense(page.request, { id, title: 'Mercato', amountCents: 1000, paidBy: paolo.id, shares })
  await page.goto(`/conti/spesa/${id}/modifica`)
  await page.getByLabel('Che cosa').fill('Pane')
  const change = { title: 'Pescheria', amountCents: 1000, category: 'other', paidBy: paolo.id, date: '2026-12-01', shares }
  const res = await paolo.phone.put(`/api/expenses/${id}`, { headers, data: { ...change, version: 1, saveId: crypto.randomUUID() } })
  expect(res.status()).toBe(204)

  await tap(page, 'Salva spesa')
  await expect(page.getByRole('alert')).toContainText('la tua modifica non è stata salvata')
  await expect(page.getByLabel('Che cosa')).toHaveValue('Pescheria')
  await shot(page, testInfo, 'conti-modifica-superata')
  await page.getByLabel('Che cosa').fill('Pane e pesce')
  await tap(page, 'Salva spesa')
  await expect(page.getByRole('link', { name: /Pane e pesce/ })).toBeVisible()
  await paolo.phone.dispose()
})

test('who was removed is there until the debt is settled', async ({ page, playwright, baseURL }, testInfo) => {
  await signIn(page)
  const { member } = await (await page.request.get('/api/me')).json()
  const paolo = await join(page, playwright, baseURL!, 'Paolo')
  const anna = await join(page, playwright, baseURL!, 'Anna')
  const share = (memberId: string, cents: number) => ({ memberId, cents })
  await addExpense(paolo.phone, {
    title: 'Regalo per la nonna', amountCents: 9000, paidBy: paolo.id, shares: [share(member.id, 3000), share(paolo.id, 3000), share(anna.id, 3000)],
  })
  await addExpense(page.request, { title: 'Luce', amountCents: 5000, category: 'home', paidBy: member.id, shares: [share(anna.id, 5000)] })
  expect((await page.request.delete(`/api/members/${anna.id}`, { headers })).status()).toBe(204)

  await page.goto('/conti')
  await debt(page, 'Anna ti deve € 20,00')
  await shot(page, testInfo, 'conti-tre-persone')
  await tap(page, 'Saldi di tutti')
  await expect(page.getByText('Non è più in famiglia')).toBeVisible()
  await shot(page, testInfo, 'conti-saldi')
  for (const amount of ['€ 60,00', '€ 20,00']) {
    await page.getByRole('link', { name: amount }).tap()
    await tap(page, 'Sì, segna come saldato')
    await expect(page).toHaveURL('/conti')
    await expect(page.getByRole('listitem').first()).toBeVisible()
    if (amount === '€ 60,00') await tap(page, 'Saldi di tutti')
  }
  await debt(page, 'Sei in pari')
  // Two people are left: their balances need no page of their own.
  await expect(page.getByRole('button', { name: 'Saldi di tutti' })).toHaveCount(0)
  await paolo.phone.dispose()
  await anna.phone.dispose()
})

test('an expense typed for a family this phone has left is not saved in the new one', async ({ page }) => {
  await signIn(page)
  await page.goto('/conti/nuova')
  await page.getByLabel('Quanto (€)').fill('10')
  await page.getByLabel('Che cosa').fill('Pane')
  // As if another window had joined it: only the cookie changes here.
  await signIn(page, { family: 'Bianchi', member: 'Paolo' })
  await tap(page, 'Salva spesa')
  await expect(page.getByRole('group', { name: 'Chi ha pagato' }).getByRole('button')).toHaveText(/Paolo/)
  await expect(page.getByLabel('Che cosa')).toHaveValue('')
  expect((await (await page.request.get('/api/expenses')).json()).expenses).toEqual([])
})

test('expenses fit narrow phones, with long words and large amounts too', async ({ page, playwright, baseURL }) => {
  await signIn(page, { member: 'Massimilianogiovannibattistaalessandroma' })
  const { member } = await (await page.request.get('/api/me')).json()
  const paolo = await join(page, playwright, baseURL!, 'Bartolomeogiuseppemariafrancescoantonio')
  const anna = await join(page, playwright, baseURL!, 'Anna')
  const id = crypto.randomUUID()
  await addExpense(page.request, {
    id, title: 'Supercalifragilistichespiralidoso'.repeat(3), amountCents: 100_000_000, paidBy: paolo.id,
    shares: [{ memberId: member.id, cents: 99_999_999 }, { memberId: anna.id, cents: 1 }],
  })
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 640 })
    for (const path of ['/conti', '/conti/nuova', '/conti/saldi', `/conti/salda/${member.id}/${paolo.id}`, `/conti/spesa/${id}`, `/conti/spesa/${id}/modifica`]) {
      await page.goto(path)
      await expect(page.locator('.primary')).toBeEnabled()
      if (path !== '/conti/nuova') await expect(page.getByText('Un momento…')).toHaveCount(0)
      if (path === '/conti') await expect(page.getByRole('listitem')).toHaveCount(1)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
      expect(await page.locator('.sheet-content').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
      for (const target of await page.locator('.sheet button:visible, .sheet a:visible, .sheet input:visible').all()) {
        expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      }
    }
  }
  await paolo.phone.dispose()
  await anna.phone.dispose()
})
