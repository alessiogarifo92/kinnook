import { expect, test, type Page, type Route } from '@playwright/test'
import { shot, signIn, watchProblems } from './helpers.ts'

const tap = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true }).tap()

/** The day in Rome, `days` from now. */
const romeDate = (days: number) => {
  const date = new Date(`${new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' })}T00:00:00Z`)
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

/** Adds an event through the API, for the signed-in member. */
async function addEvent(page: Page, event: Record<string, unknown>) {
  const { member } = await (await page.request.get('/api/me')).json()
  const id = crypto.randomUUID()
  const res = await page.request.post('/api/events', {
    headers: { Origin: `http://localhost:${process.env.E2E_PORT || 4173}` },
    data: { id, time: null, repeat: null, repeatUntil: null, memberIds: [member.id], ...event },
  })
  expect(res.status()).toBe(204)
  return id
}

test('create, change and delete events, and read them from a calendar app', async ({ page, playwright, baseURL }, testInfo) => {
  await signIn(page)
  await page.goto('/agenda')
  await expect(page.getByText('Nessun impegno.')).toBeVisible()
  await shot(page, testInfo, 'agenda-vuota')

  // A weekly event from tomorrow.
  await tap(page, 'Aggiungi evento')
  await page.getByLabel('Cosa').fill('Nuoto')
  await tap(page, 'Domani')
  await tap(page, 'Salva evento')
  await expect(page.getByRole('alert')).toContainText('Scegli l’ora')
  // From here: the browser reports the refusal above as an error.
  const problems = watchProblems(page)
  await page.getByLabel('Ora').fill('17:00')
  await shot(page, testInfo, 'agenda-nuovo-evento')
  await tap(page, 'Ogni settimana')
  await page.getByRole('button', { name: 'Marta' }).scrollIntoViewIfNeeded()
  await shot(page, testInfo, 'agenda-nuovo-evento-ripetuto')
  await tap(page, 'Salva evento')

  await expect(page).toHaveURL(`/agenda/${romeDate(1)}`)
  const swimming = page.getByRole('link', { name: '17:00 Nuoto' })
  await expect(swimming).toHaveCount(1)

  // The week after, only that time is changed.
  await page.goto(`/agenda/${romeDate(8)}`)
  await swimming.tap()
  await expect(page.getByText('Ogni settimana')).toBeVisible()
  await shot(page, testInfo, 'agenda-evento')
  await tap(page, 'Modifica')
  await shot(page, testInfo, 'agenda-quale-modificare')
  await tap(page, /^Solo /)
  await page.getByLabel('Cosa').fill('Nuoto, gara')
  await page.getByLabel('Tutto il giorno').check()
  await tap(page, 'Salva evento')
  await expect(page.getByRole('link', { name: 'Tutto il giorno Nuoto, gara' })).toBeVisible()
  await expect(swimming).toHaveCount(0)

  // Every time: the first day of the series, and a warning when another rhythm brings the changed days back.
  await page.goto(`/agenda/${romeDate(15)}`)
  await swimming.tap()
  await tap(page, 'Modifica')
  await tap(page, 'Tutte le volte')
  await expect(page.getByLabel('Primo giorno')).toHaveValue(romeDate(1))
  await expect(page.getByRole('button', { name: 'Domani' })).toHaveCount(0)
  await shot(page, testInfo, 'agenda-modifica-serie')
  await tap(page, 'Ogni mese')
  await page.getByText(/tornano in agenda/).scrollIntoViewIfNeeded()
  await shot(page, testInfo, 'agenda-modifica-serie-ritmo')

  // And the one of the week after that is deleted.
  await page.goto(`/agenda/${romeDate(15)}`)
  await swimming.tap()
  await tap(page, 'Elimina')
  await shot(page, testInfo, 'agenda-elimina')
  await tap(page, /^Solo /)
  await expect(page.getByText('Nessun impegno.')).toBeVisible()

  // The calendar app has the link, and no session.
  await page.goto('/agenda')
  await tap(page, 'Collega Google o Apple Calendar')
  await shot(page, testInfo, 'agenda-collega')
  await tap(page, 'Crea link')
  const link = await page.getByLabel('Link del calendario').inputValue()
  expect(link).toMatch(new RegExp(`^${baseURL}/api/ics/[\\w-]{43}$`))
  await shot(page, testInfo, 'agenda-collega-link')
  const calendarApp = await playwright.request.newContext()
  const res = await calendarApp.get(link)
  expect(res.status()).toBe(200)
  expect(res.headers()['content-type']).toBe('text/calendar; charset=utf-8')
  const feed = await res.text()
  const compact = (days: number) => romeDate(days).replaceAll('-', '')
  expect(feed).toContain(`DTSTART;TZID=Europe/Rome:${compact(1)}T170000\r\nRRULE:FREQ=WEEKLY\r\n`)
  expect(feed).toContain(`EXDATE;TZID=Europe/Rome:${compact(8)}T170000,${compact(15)}T170000\r\n`)
  expect(feed).toContain(`DTSTART;VALUE=DATE:${compact(8)}\r\nSUMMARY:Nuoto\\, gara\r\n`)

  // A new link turns the old one off.
  await page.goto('/agenda/collega')
  await tap(page, 'Crea un nuovo link')
  await shot(page, testInfo, 'agenda-collega-nuovo')
  await tap(page, 'Sì, crea un nuovo link')
  await expect(page.getByLabel('Link del calendario')).not.toHaveValue(link)
  expect((await calendarApp.get(link)).status()).toBe(404)
  expect((await calendarApp.get(await page.getByLabel('Link del calendario').inputValue())).status()).toBe(200)
  await calendarApp.dispose()

  // Every remaining time.
  await page.goto(`/agenda/${romeDate(1)}`)
  await swimming.tap()
  await tap(page, 'Elimina')
  await tap(page, 'Tutte le volte')
  await expect(page.getByText('Nessun impegno.')).toBeVisible()
  await page.goto(`/agenda/${romeDate(22)}`)
  await expect(page.getByText('Nessun impegno.')).toBeVisible()

  // No error, with the policies of public/_headers in force.
  problems.expectNone()
})

test('an event changed on another phone in the meantime is not undone', async ({ page }, testInfo) => {
  await signIn(page)
  const { member } = await (await page.request.get('/api/me')).json()
  const id = await addEvent(page, { title: 'Nuoto', date: romeDate(0) })
  await page.goto(`/agenda/evento/${id}/${romeDate(0)}/modifica`)
  await page.getByLabel('Cosa').fill('Corsa')
  // Another phone moves it to tomorrow.
  const res = await page.request.put(`/api/events/${id}`, {
    headers: { Origin: `http://localhost:${process.env.E2E_PORT || 4173}` },
    data: {
      title: 'Tennis', date: romeDate(1), time: null, repeat: null, repeatUntil: null, memberIds: [member.id], version: 1,
      saveId: crypto.randomUUID(),
    },
  })
  expect(res.status()).toBe(204)
  await tap(page, 'Salva evento')
  await expect(page.getByRole('alert')).toContainText('la tua modifica non è stata salvata')
  await expect(page.getByLabel('Cosa')).toHaveValue('Tennis')
  await shot(page, testInfo, 'agenda-modifica-superata')
  await tap(page, 'Salva evento')
  await expect(page).toHaveURL(`/agenda/${romeDate(1)}`)
  await expect(page.getByRole('link', { name: /Tennis/ })).toBeVisible()
})

test('an event and a change whose answers were lost are saved once', async ({ page }) => {
  await signIn(page)
  const lost = new Set<string>()
  await page.context().route('**/api/events**', loseFirst)
  await page.context().route('**/api/events/**', loseFirst)
  async function loseFirst(route: Route) {
    const method = route.request().method()
    if (method === 'GET' || lost.has(method)) return route.continue()
    lost.add(method)
    // The server saves it, but the phone does not get to know.
    await route.fetch()
    await route.abort('connectionreset')
  }
  const saveTwice = async () => {
    await tap(page, 'Salva evento')
    await expect(page.getByRole('alert')).toContainText('Sei senza connessione')
    await tap(page, 'Salva evento')
  }
  await page.goto(`/agenda/nuovo/${romeDate(1)}`)
  await page.getByLabel('Cosa').fill('Nuoto')
  await page.getByLabel('Tutto il giorno').check()
  await tap(page, 'Ogni settimana')
  await saveTwice()
  await expect(page).toHaveURL(`/agenda/${romeDate(1)}`)
  // This week or the next: the first time, and maybe the second.
  await expect(page.getByRole('link', { name: /Nuoto/ }).first()).toBeVisible()
  const nuoto = async () => {
    const { occurrences } = await (await page.request.get(`/api/events?from=${romeDate(1)}&to=${romeDate(8)}`)).json()
    return occurrences.map(({ date, title }: { date: string; title: string }) => `${date} ${title}`)
  }
  expect(await nuoto()).toEqual([`${romeDate(1)} Nuoto`, `${romeDate(8)} Nuoto`])

  await page.getByRole('link', { name: /Nuoto/ }).first().tap()
  await tap(page, 'Modifica')
  await page.getByRole('button', { name: /^Solo/ }).tap()
  await page.getByLabel('Cosa').fill('Gara')
  await saveTwice()
  await expect(page).toHaveURL(`/agenda/${romeDate(1)}`)
  expect(await nuoto()).toEqual([`${romeDate(1)} Gara`, `${romeDate(8)} Nuoto`])
})

test('one time of a series that is not there any more is not said to be deleted', async ({ page, baseURL }, testInfo) => {
  await signIn(page)
  const id = await addEvent(page, { title: 'Nuoto', date: romeDate(1), repeat: 'weekly' })
  await page.goto(`/agenda/evento/${id}/${romeDate(1)}/elimina`)
  const only = page.getByRole('button', { name: /^Solo/ })
  await expect(only).toBeVisible()
  // Somebody else moves the series.
  const { member } = await (await page.request.get('/api/me')).json()
  const data = {
    title: 'Nuoto', date: romeDate(2), time: null, repeat: 'weekly', repeatUntil: null, memberIds: [member.id],
    version: 1, saveId: crypto.randomUUID(),
  }
  expect((await page.request.put(`/api/events/${id}`, { headers: { Origin: baseURL! }, data })).status()).toBe(204)
  await only.tap()
  await expect(page.getByRole('alert')).toContainText('Controlla l’agenda')
  await shot(page, testInfo, 'agenda-elimina-spostato')
  await tap(page, 'Vai all’agenda')
  await expect(page.getByRole('link', { name: /Nuoto/ }).first()).toBeVisible()
})

test('a full agenda', async ({ page, playwright, baseURL }, testInfo) => {
  await signIn(page)
  // Luca joins from his own phone.
  const headers = { Origin: baseURL! }
  const { token } = await (await page.request.post('/api/invites', { headers, data: {} })).json()
  const phone = await playwright.request.newContext({ baseURL })
  await phone.post('/api/join', { headers: { ...headers, 'CF-Connecting-IP': `198.19.0.${testInfo.parallelIndex}` }, data: { token, name: 'Luca' } })
  await phone.dispose()
  const { members } = await (await page.request.get('/api/me')).json()
  const everybody = members.map(({ id }: { id: string }) => id)

  await addEvent(page, { title: 'Compleanno di nonna', date: romeDate(0), memberIds: everybody })
  await addEvent(page, { title: 'Mercato', date: romeDate(0), time: '09:30', memberIds: everybody.slice(1) })
  await addEvent(page, { title: 'Riunione con gli insegnanti per la gita di primavera al museo', date: romeDate(0), time: '15:30' })
  await addEvent(page, { title: 'Parco', date: romeDate(1), time: '11:00' })
  await page.goto('/agenda')
  await expect(page.getByRole('listitem')).toHaveCount(4)
  await expect(page.getByRole('listitem').first()).toContainText('Tutti')
  await shot(page, testInfo, 'agenda-piena')
  await tap(page, 'Settimana dopo')
  await expect(page.getByText('Nessun impegno.')).toBeVisible()
  await page.goBack()
  await expect(page).not.toHaveURL(/agenda/)
})

test('the calendar fits narrow phones, with long words too', async ({ page }) => {
  await signIn(page, { member: 'Massimilianogiovannibattistaalessandroma' })
  await addEvent(page, { title: 'Supercalifragilistichespiralidoso'.repeat(3), date: romeDate(0), repeat: 'daily' })
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 640 })
    const event = page.getByRole('link', { name: /Supercali/ }).first()
    for (const path of ['/agenda', 'event', '/agenda/nuovo', '/agenda/collega']) {
      if (path === 'event') await event.tap()
      else await page.goto(path)
      await expect(page.locator('.primary')).toBeEnabled()
      if (path === '/agenda') {
        await expect(event).toBeVisible()
        // Seven days across leave 44px each from 360px up; narrower phones keep the height.
        const day = (await page.getByRole('group', { name: 'Giorni' }).getByRole('button').first().boundingBox())!
        expect(day.width).toBeGreaterThanOrEqual(width === 320 ? 38 : 44)
        expect(day.height).toBeGreaterThanOrEqual(58)
      }
      if (path === '/agenda/nuovo') await tap(page, 'Scegli')
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
      expect(await page.locator('.sheet-content').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    }
  }
})
