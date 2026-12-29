import { expect, test, type Page } from '@playwright/test'
import { newEmail, readCode, shot, signIn, useOwnAddress, watchProblems } from './helpers.ts'

const title = (page: Page) => page.getByRole('heading', { level: 1 })

test('create a family, invite, join from another phone', async ({ page, browser, baseURL }, testInfo) => {
  await useOwnAddress(page.context())
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Ho un invito' })).toBeVisible()
  await expect(page.getByRole('navigation')).toHaveCount(0)
  await shot(page, testInfo, 'benvenuto')

  await page.getByRole('button', { name: 'Crea una famiglia' }).tap()
  await page.getByLabel('Nome della famiglia').fill('Rossi')
  await page.getByLabel('Il tuo nome').fill('Marta')
  const email = newEmail()
  await page.getByLabel('La tua email').fill(email)
  await shot(page, testInfo, 'nuova-famiglia')
  await page.getByRole('button', { name: 'Mandami il codice' }).tap()
  await expect(title(page)).toHaveText('Il tuo codice')
  const code = await readCode(page, email)
  await page.getByLabel('Codice di 6 cifre').fill(code === '000 000' ? '111111' : '000000')
  await page.getByRole('button', { name: 'Crea famiglia' }).tap()
  await expect(page.getByRole('alert')).toContainText('Il codice non è giusto')
  await shot(page, testInfo, 'codice-sbagliato')
  // The phone may close the app while the email is being read.
  await page.goto('/')
  await expect(title(page)).toHaveText('Il tuo codice')
  await page.getByLabel('Codice di 6 cifre').fill(code)
  await shot(page, testInfo, 'codice')
  await page.getByRole('button', { name: 'Crea famiglia' }).tap()

  await expect(title(page)).toHaveText('Famiglia')
  // Back does not lead to the form again.
  await page.goBack()
  await expect(title(page)).toHaveText('Oggi')
  await page.goto('/famiglia')
  // The cookie survives a reload, on http://localhost too.
  await page.reload()
  await page.getByRole('button', { name: 'Aggiungi persona' }).tap()
  const link = await page.getByLabel('Link di invito').inputValue()
  expect(link).toMatch(new RegExp(`^${baseURL}/entra#[\\w-]{43}$`))
  await shot(page, testInfo, 'invito')

  const other = await browser.newContext(testInfo.project.use)
  await useOwnAddress(other)
  const phone = await other.newPage()
  const problems = watchProblems(phone)
  const requests: string[] = []
  phone.on('request', (request) => requests.push(request.url()))
  await phone.goto(link)
  await expect(phone.getByRole('heading', { name: 'Ti invita la famiglia Rossi' })).toBeVisible()
  await expect(phone.getByRole('heading', { name: 'Prima installa, poi incolla' })).toBeVisible()
  // The token stays in the fragment: no address sent to the server contains it.
  expect(requests.filter((url) => new URL(url).pathname + new URL(url).search).join()).not.toContain(link.split('#')[1]!)
  await shot(phone, testInfo, 'entra-dal-link')

  // Opening the page did not consume the invite.
  await phone.reload()
  await phone.getByLabel('Il tuo nome').fill('Luca')
  await phone.getByRole('button', { name: 'Entra in famiglia' }).tap()
  await expect(title(phone)).toHaveText('Oggi')
  await phone.getByRole('link', { name: 'La tua famiglia' }).tap()
  await expect(phone.getByRole('listitem')).toHaveText(['MMarta', 'LLucaTu'])

  // No error so far, with the policies of public/_headers in force.
  await expect(phone.locator('.member-avatar').first()).toHaveCSS('background-color', 'rgb(176, 58, 46)')
  problems.expectNone()

  await phone.goto('/')
  await phone.goto(link)
  await expect(phone.getByRole('heading', { name: 'Sei già in famiglia' })).toBeVisible()
  await shot(phone, testInfo, 'entra-gia-in-famiglia')

  // Marta sees Luca and removes him: his phone is logged out.
  await page.goto('/famiglia')
  await shot(page, testInfo, 'famiglia')
  await page.getByRole('link', { name: 'Luca' }).tap()
  await shot(page, testInfo, 'persona')
  await page.getByRole('button', { name: 'Togli dalla famiglia' }).tap()
  await shot(page, testInfo, 'togli-conferma')
  await page.getByRole('button', { name: 'Sì, togli Luca' }).tap()
  await expect(page.getByRole('listitem')).toHaveText(['MMartaTu'])
  await phone.goto('/')
  await expect(phone.getByRole('alert')).toContainText('non è più collegato alla famiglia')
  await shot(phone, testInfo, 'benvenuto-scollegato')
  await phone.goto(link)
  await expect(phone.getByRole('alert')).toContainText('già stato usato')
  await shot(phone, testInfo, 'entra-link-usato')
  await other.close()
})

test('come back with a pasted re-join link and log out the other phone', async ({ page, browser }, testInfo) => {
  await signIn(page)
  await page.goto('/famiglia')
  await page.getByRole('link', { name: 'Marta' }).tap()
  await page.getByRole('button', { name: 'Crea link per rientrare' }).tap()
  const link = await page.getByLabel('Link di invito').inputValue()

  const other = await browser.newContext(testInfo.project.use)
  await useOwnAddress(other)
  const phone = await other.newPage()
  await phone.goto('/')
  await phone.getByRole('button', { name: 'Ho un invito' }).tap()
  await shot(phone, testInfo, 'entra')
  await phone.getByLabel('Link di invito').fill(`Entra nella nostra famiglia su Kinnook: ${link}`)
  await phone.getByLabel('Disconnetti gli altri miei telefoni').check()
  await shot(phone, testInfo, 'entra-rientro')
  await phone.getByRole('button', { name: 'Entra come Marta' }).tap()
  await expect(title(phone)).toHaveText('Oggi')

  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Ho un invito' })).toBeVisible()

  // Log out of the last phone, then recover with the recovery secret.
  await phone.goto('/famiglia')
  await phone.getByRole('button', { name: 'Esci da questo telefono' }).tap()
  await shot(phone, testInfo, 'esci-conferma')
  await phone.getByRole('button', { name: 'Sì, esci' }).tap()
  await phone.getByRole('button', { name: 'Rientra con la tua email' }).tap()
  await phone.getByRole('button', { name: 'Ho un codice di recupero' }).tap()
  await phone.getByLabel('Codice di recupero').fill(process.env.RECOVERY_SECRET!)
  await shot(phone, testInfo, 'recupero')
  await phone.getByRole('button', { name: 'Continua' }).tap()
  // The local database keeps the families of earlier runs: the newest Marta is not necessarily the last one.
  await phone.getByRole('button', { name: 'Marta', exact: true }).first().tap()
  await phone.getByRole('button', { name: 'Crea link per rientrare' }).tap()
  await phone.getByRole('button', { name: 'Entra su questo telefono' }).tap()
  await phone.getByRole('button', { name: 'Entra come Marta' }).tap()
  await expect(title(phone)).toHaveText('Oggi')
  await other.close()
})

test('the creator comes back with a code sent to the same email', async ({ page, browser }, testInfo) => {
  const email = newEmail()
  await signIn(page, { email })
  await signIn(page, { email, family: 'Nonni e zii' })

  const other = await browser.newContext(testInfo.project.use)
  await useOwnAddress(other)
  const phone = await other.newPage()
  const problems = watchProblems(phone)
  await phone.goto('/')
  await phone.getByRole('button', { name: 'Rientra con la tua email' }).tap()
  await shot(phone, testInfo, 'rientra')
  await phone.getByLabel('La tua email').fill(email.toUpperCase())
  await phone.getByRole('button', { name: 'Mandami il codice' }).tap()
  // Before that the code has not left.
  await expect(title(phone)).toHaveText('Il tuo codice')
  await phone.getByLabel('Codice di 6 cifre').fill(await readCode(phone, email))
  await phone.getByLabel('Disconnetti gli altri miei telefoni').check()
  await shot(phone, testInfo, 'rientra-codice')
  await phone.getByRole('button', { name: 'Rientra' }).tap()
  await phone.getByRole('button', { name: 'Nonni e zii' }).tap()
  await shot(phone, testInfo, 'rientra-quale-famiglia')
  await phone.getByRole('button', { name: 'Rientra' }).tap()
  await expect(title(phone)).toHaveText('Oggi')
  await phone.getByRole('link', { name: 'La tua famiglia' }).tap()
  await expect(phone.getByRole('heading', { name: 'Nonni e zii' })).toBeVisible()
  problems.expectNone()

  // The phone that was in that family is out.
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Ho un invito' })).toBeVisible()
  await other.close()
})

test('an email without a family is told only after its code', async ({ page }, testInfo) => {
  await useOwnAddress(page.context())
  const email = newEmail()
  await page.goto('/recupero')
  await page.getByLabel('La tua email').fill(email)
  await page.getByRole('button', { name: 'Mandami il codice' }).tap()
  // Before that the code has not left.
  await expect(title(page)).toHaveText('Il tuo codice')
  await page.getByLabel('Codice di 6 cifre').fill(await readCode(page, email))
  await page.getByRole('button', { name: 'Rientra' }).tap()
  await expect(page.getByRole('heading', { name: 'Con questa email non c’è nessuna famiglia' })).toBeVisible()
  await shot(page, testInfo, 'rientra-nessuna-famiglia')
})

test('a missing connection is explained', async ({ page }, testInfo) => {
  await page.route('**/api/me', (route) => route.abort('internetdisconnected'))
  await page.goto('/spesa')
  await expect(page.getByRole('alert')).toContainText('senza connessione')
  await shot(page, testInfo, 'senza-connessione')
  await page.unroute('**/api/me')
  await page.getByRole('button', { name: 'Riprova' }).tap()
  await expect(page.getByRole('button', { name: 'Ho un invito' })).toBeVisible()
})

test('a connected phone opens without a connection', async ({ page }) => {
  await signIn(page)
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'La tua famiglia' })).toBeVisible()
  await page.route('**/api/me', (route) => route.abort('internetdisconnected'))
  await page.goto('/famiglia')
  await expect(page.getByRole('listitem')).toHaveText(['MMartaTu'])
})

test('the public screens fit a 320px phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  for (const path of ['/', '/crea-famiglia', '/entra', '/recupero', '/recupero/installazione', '/recupero/codice']) {
    if (path === '/recupero/codice') {
      await page.evaluate(() => {
        const email = 'un.indirizzo.piuttosto.lungo.di.famiglia@example.com'
        localStorage.setItem('kinnook.code', JSON.stringify({ purpose: 'recover', email, sentAt: Date.now() }))
      })
    }
    await page.goto(path)
    const button = page.locator('.primary')
    await expect(button).toBeVisible()
    const box = (await button.boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual(568)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    expect(await page.locator('.sheet-content').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  }
})
