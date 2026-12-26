import { expect, test, type Page } from '@playwright/test'
import { shot, signIn, watchProblems } from './helpers.ts'

const headers = { Origin: `http://localhost:${process.env.E2E_PORT || 4173}` }
const tap = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).tap()
const heading = (page: Page, name: string) => expect(page.getByRole('heading', { name })).toBeVisible()
const items = async (page: Page) =>
  ((await (await page.request.get('/api/items')).json()) as { name: string; qty: string | null }[]).map(({ name, qty }) => [name, qty])

const norma = {
  title: 'Pasta alla Norma', servings: 4, steps: 'Friggi le melanzane.\nPrepara il sugo con pomodoro e basilico, unisci alla pasta.',
  ingredients: [
    { name: 'Melanzane', qty: '2' }, { name: 'Pomodori pelati', qty: '800 g' }, { name: 'Ricotta salata', qty: '100 g' }, { name: 'Basilico', qty: null },
  ],
}
async function addRecipe(page: Page, change = {}) {
  const id = crypto.randomUUID()
  expect((await page.request.post('/api/recipes', { headers, data: { id, ...norma, ...change } })).status()).toBe(204)
  return id
}

test('write a recipe, change it and delete it', async ({ page }, testInfo) => {
  await signIn(page)
  await page.goto('/ricette')
  await heading(page, 'Nessuna ricetta')
  await shot(page, testInfo, 'ricette-vuote')

  await tap(page, 'Aggiungi ricetta')
  await tap(page, 'Salva ricetta')
  await expect(page.getByRole('alert')).toContainText('Scrivi il nome della ricetta')
  // From here: the browser reports the refusal above as an error.
  const problems = watchProblems(page)
  await page.getByLabel('Nome').fill(norma.title)
  await tap(page, '4')
  for (const [i, { name, qty }] of norma.ingredients.entries()) {
    if (i === 0) await page.getByLabel('Ingrediente 1', { exact: true }).tap()
    await expect(page.getByLabel(`Ingrediente ${i + 1}`, { exact: true })).toBeFocused()
    await page.keyboard.type(name)
    await page.getByLabel(`Ingrediente ${i + 1}`, { exact: true }).press('Enter')
    await expect(page.getByLabel(`Quantità ${i + 1}`)).toBeFocused()
    await page.keyboard.type(qty ?? '')
    if (i < norma.ingredients.length - 1) await page.keyboard.press('Enter')
  }
  await page.getByLabel('Come si fa (facoltativo)').fill(norma.steps)
  await page.getByLabel('Nome').scrollIntoViewIfNeeded()
  await shot(page, testInfo, 'ricette-nuova')
  await page.getByLabel('Come si fa (facoltativo)').scrollIntoViewIfNeeded()
  await shot(page, testInfo, 'ricette-nuova-fine')
  // Two taps in a row add one recipe.
  await page.getByRole('button', { name: 'Salva ricetta' }).dblclick()
  await expect(page).toHaveURL('/ricette')
  await expect(page.getByRole('listitem')).toHaveText(['Pasta alla Norma4 persone'])
  for (const [title, servings] of [['Pancake della domenica', 3], ['Polpette al sugo', 4], ['Torta di mele', 8]]) await addRecipe(page, { title, servings })
  await page.reload()
  await expect(page.getByRole('listitem')).toHaveCount(4)
  await shot(page, testInfo, 'ricette-elenco')

  await page.getByRole('link', { name: /Norma/ }).tap()
  await heading(page, 'Ingredienti per 4')
  await expect(page.getByRole('listitem')).toHaveText(['Melanzane2', 'Pomodori pelati800 g', 'Ricotta salata100 g', 'Basilico'])
  await shot(page, testInfo, 'ricette-ricetta')
  await tap(page, 'Modifica')
  await tap(page, 'Togli ingrediente 2')
  await tap(page, 'Altro')
  await page.getByLabel('Quante persone', { exact: true }).fill('5')
  await shot(page, testInfo, 'ricette-modifica')
  await tap(page, 'Salva ricetta')
  await heading(page, 'Ingredienti per 5')
  await expect(page.getByRole('listitem')).toHaveCount(3)

  await tap(page, 'Elimina')
  await heading(page, 'Eliminare “Pasta alla Norma”?')
  await shot(page, testInfo, 'ricette-elimina')
  await tap(page, 'Sì, elimina')
  await expect(page).toHaveURL('/ricette')
  await expect(page.getByRole('listitem')).toHaveCount(3)
  problems.expectNone()
})

test('add all the ingredients, or some, to the shopping list', async ({ page }, testInfo) => {
  const problems = watchProblems(page)
  await signIn(page)
  const id = await addRecipe(page)
  await page.goto(`/ricette/${id}`)
  await tap(page, 'Aggiungi alla spesa')
  await heading(page, 'Che cosa manca?')
  await page.getByRole('button', { name: 'Aggiungi 4 ingredienti' }).dblclick()
  await expect(page.getByRole('status')).toHaveText('4 ingredienti aggiunti alla spesa')
  await shot(page, testInfo, 'ricette-aggiunti')
  await expect.poll(() => items(page)).toEqual(norma.ingredients.map(({ name, qty }) => [name, qty]))

  await tap(page, 'Torna alla ricetta')
  await tap(page, 'Aggiungi alla spesa')
  await page.getByRole('checkbox', { name: /Melanzane/ }).tap()
  await page.getByRole('checkbox', { name: /Ricotta/ }).tap()
  await shot(page, testInfo, 'ricette-alla-spesa')
  await tap(page, 'Aggiungi 2 ingredienti')
  await expect(page.getByRole('status')).toHaveText('2 ingredienti aggiunti alla spesa')
  await tap(page, 'Vai alla spesa')
  await heading(page, '6 da comprare')
  await expect(page.getByRole('listitem').filter({ hasText: 'Basilico' })).toHaveCount(2)
  problems.expectNone()
})

test('ingredients whose answer was lost are not added twice', async ({ page }, testInfo) => {
  await signIn(page)
  await page.goto(`/ricette/${await addRecipe(page)}/spesa`)
  let lost = false
  await page.context().route('**/to-list', async (route) => {
    if (lost) return route.continue()
    lost = true
    // The server saves them, but the phone does not get to know.
    await route.fetch()
    await route.abort('connectionreset')
  })
  await tap(page, 'Aggiungi 4 ingredienti')
  await expect(page.getByRole('alert')).toContainText('Sei senza connessione')
  await expect.poll(() => items(page)).toHaveLength(4)
  await expect(page.getByRole('checkbox', { name: /Basilico/ })).toBeDisabled()
  await shot(page, testInfo, 'ricette-senza-risposta')
  // Another section and back, without loading the app again.
  await page.getByRole('link', { name: 'Spesa' }).tap()
  await expect(page.getByRole('listitem').filter({ hasText: 'Basilico' })).toHaveCount(1)
  await page.goBack()
  await tap(page, 'Aggiungi 4 ingredienti')
  await expect(page.getByRole('status')).toHaveText('4 ingredienti aggiunti alla spesa')
  expect(await items(page)).toHaveLength(4)
})

test('ingredients whose answer was lost some minutes ago are chosen again', async ({ page }, testInfo) => {
  await signIn(page)
  await page.goto(`/ricette/${await addRecipe(page)}/spesa`)
  await page.context().route('**/to-list', (route) => route.abort('connectionreset'), { times: 1 })
  await tap(page, 'Aggiungi 4 ingredienti')
  await expect(page.getByRole('alert')).toContainText('Sei senza connessione')
  await page.clock.setFixedTime(Date.now() + 5 * 60_000)
  await tap(page, 'Aggiungi 4 ingredienti')
  await expect(page.getByText('Guarda nella spesa che cosa c’è già')).toBeVisible()
  await shot(page, testInfo, 'ricette-si-ricomincia')
  await page.getByRole('checkbox', { name: /Basilico/ }).uncheck()
  await tap(page, 'Aggiungi 3 ingredienti')
  await expect(page.getByRole('status')).toHaveText('3 ingredienti aggiunti alla spesa')
  expect(await items(page)).toHaveLength(3)
})

test('a recipe typed for a family this phone has left is not saved in the new one', async ({ page }) => {
  await signIn(page)
  await page.goto('/ricette/nuova')
  await page.getByLabel('Nome').fill('Polpette')
  // As if another window had joined it: only the cookie changes here.
  await signIn(page, { family: 'Bianchi', member: 'Paolo' })
  await tap(page, 'Salva ricetta')
  await expect(page.getByLabel('Nome')).toHaveValue('')
  expect(await (await page.request.get('/api/recipes')).json()).toEqual([])
})

test('recipes fit narrow phones, with long words too', async ({ page }, testInfo) => {
  await signIn(page)
  const long = 'Supercalifragilistichespiralidoso'.repeat(3)
  const id = await addRecipe(page, {
    title: long.slice(0, 80), servings: 99, steps: long,
    ingredients: Array.from({ length: 50 }, (_, i) => ({ name: `${i}${long}`.slice(0, 80), qty: long.slice(0, 30) })),
  })
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 640 })
    for (const path of ['', '/nuova', `/${id}`, `/${id}/modifica`, `/${id}/spesa`, `/${id}/elimina`]) {
      await page.goto(`/ricette${path}`)
      await expect(page.locator('.primary')).toBeEnabled()
      await expect(page.getByText('Un momento…')).toHaveCount(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
      expect(await page.locator('.sheet-content').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
      const targets = page.locator('.sheet button:visible, .sheet a:visible, .sheet label.check:visible, .sheet input[type=text]:visible, .sheet textarea:visible')
      for (const height of await targets.evaluateAll((all) => all.map((el) => el.getBoundingClientRect().height))) {
        expect(height).toBeGreaterThanOrEqual(44)
      }
      if (width === 320 && path) await shot(page, testInfo, `ricette-lunghe${path.replace(`/${id}`, '-r').replace('/', '-')}`)
    }
  }
})
