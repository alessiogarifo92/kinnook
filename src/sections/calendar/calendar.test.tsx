import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../../app/App.tsx'
import { failure, me, noContent, offline, stubApi } from '../../test/api.ts'

const token = 'a'.repeat(43)
type Routes = Parameters<typeof stubApi>[0]

// Saturday 26 December 2026, 10:00 in Rome.
beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-26T09:00:00Z') }))
afterEach(() => vi.useRealTimers())

const WEEK = 'GET /events?from=2026-12-21&to=2027-01-03'
const occurrence = { eventId: 'e1', date: '2026-12-26', title: 'Dentista', time: '12:45', repeats: false, memberIds: ['m2'] }
const occurrences = [
  { ...occurrence, eventId: 'e0', title: 'Festa', time: null, memberIds: ['m1', 'm2'] },
  occurrence,
  { ...occurrence, eventId: 'e2', date: '2026-12-28', title: 'Nuoto', time: '17:00', repeats: true, memberIds: ['m2', 'm3'] },
  { ...occurrence, eventId: 'e3', date: '2027-01-02', title: 'Troppo lontano' },
]
const series = {
  id: 'e2', title: 'Nuoto', date: '2026-12-07', time: '17:00', repeat: 'weekly', repeatUntil: '2027-03-01', memberIds: ['m2', 'm3'],
  version: 3,
}
const single = { ...series, id: 'e1', title: 'Dentista', date: '2026-12-26', time: '12:45', repeat: null, repeatUntil: null, memberIds: ['m2'] }
const ON_SERIES = 'GET /events/e2/occurrences/2026-12-28'
const ON_SINGLE = 'GET /events/e1/occurrences/2026-12-26'

async function open(path: string, routes: Routes = {}) {
  const calls = stubApi({ 'GET /me': me, [WEEK]: { occurrences }, [ON_SERIES]: series, [ON_SINGLE]: single, ...routes })
  window.history.replaceState(null, '', path)
  render(<App />)
  await vi.waitFor(() => expect(screen.queryByText('Un momento…')).toBeNull())
  return calls
}
const title = () => screen.getByRole('heading', { level: 1 }).textContent
const days = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
const rows = () => screen.queryAllByRole('listitem').map((li) => li.textContent)
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const tap = (name: string | RegExp) => fireEvent.click(button(name))
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const pressed = (group: string) =>
  within(screen.getByRole('group', { name: group })).getAllByRole('button', { pressed: true }).map((b) => b.textContent)
const sent = (calls: Awaited<ReturnType<typeof open>>, method: string) => calls.filter(({ route }) => route.startsWith(method))
const path = () => window.location.pathname
const value = (label: string) => screen.getByLabelText<HTMLInputElement>(label).value
/** Every page of a change reads the event again. */
const settled = () => vi.waitFor(() => expect(screen.queryByText('Un momento…')).toBeNull())
const saveId = expect.stringMatching(/^[\w-]{36}$/)

describe('day list', () => {
  it('shows the chosen day and the days after it that have events, with who they are for', async () => {
    await open('/agenda')
    expect(title()).toBe('Agenda')
    expect(screen.getByText('Dicembre 2026')).toBeTruthy()
    expect(days()).toEqual(['Sabato 26', 'Lunedì 28'])
    // Anna (m3) was removed, but the event still names her. "Tutti" is every active member.
    expect(rows()).toEqual(['Tutto il giornoFestaTutti', '12:45DentistaLuca', '17:00NuotoLuca, Anna'])
  })

  it('has a strip with the days of the week', async () => {
    await open('/agenda')
    const strip = within(screen.getByRole('group', { name: 'Giorni' }))
    expect(strip.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'lun21', 'mar22', 'mer23', 'gio24', 'ven25', 'sab26', 'dom27',
    ])
    expect(strip.getByRole('button', { pressed: true }).getAttribute('aria-label')).toBe('Sabato 26 dicembre')
    expect(strip.getByRole('button', { current: 'date' }).textContent).toBe('sab26')

    tap('Domenica 27 dicembre')
    expect(path()).toBe('/agenda/2026-12-27')
    expect(days()).toEqual(['Domenica 27', 'Lunedì 28', 'Sabato 2 gennaio'])
    expect(screen.getByText('Nessun impegno.')).toBeTruthy()
  })

  it('moves on to the new day when it is left open past midnight, but not from a day that was chosen', async () => {
    const next = 'GET /events?from=2026-12-28&to=2027-01-10'
    await open('/agenda', { [next]: { occurrences: [] } })
    const strip = within(screen.getByRole('group', { name: 'Giorni' }))
    // The phone was asleep on Sunday night.
    vi.setSystemTime(new Date('2026-12-26T23:00:00Z'))
    act(() => void fireEvent(document, new Event('visibilitychange')))
    expect(days()[0]).toBe('Domenica 27')
    expect(strip.getByRole('button', { pressed: true, current: 'date' }).textContent).toBe('dom27')

    tap('Sabato 26 dicembre')
    vi.setSystemTime(new Date('2026-12-28T09:00:00Z'))
    act(() => void fireEvent(document, new Event('visibilitychange')))
    expect(days()[0]).toBe('Sabato 26')
    expect(path()).toBe('/agenda/2026-12-26')
  })

  it('moves on also while it stays on screen', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: new Date('2026-12-26T22:59:30Z') })
    await open('/agenda')
    expect(days()[0]).toBe('Sabato 26')
    act(() => void vi.advanceTimersByTime(60_000))
    expect(days()[0]).toBe('Domenica 27')
  })

  it('changes week', async () => {
    const later = { occurrences: [{ ...occurrence, date: '2027-01-02', title: 'Cinema' }] }
    await open('/agenda', { 'GET /events?from=2026-12-28&to=2027-01-10': later })
    tap('Settimana dopo')
    expect(path()).toBe('/agenda/2027-01-02')
    expect(await screen.findByText('Cinema')).toBeTruthy()
    expect(screen.getByText('Gennaio 2027')).toBeTruthy()
    tap('Settimana prima')
    expect(path()).toBe('/agenda/2026-12-26')
    expect(await screen.findByText('Festa')).toBeTruthy()
  })

  it('explains a failure and tries again', async () => {
    const routes: Routes = { [WEEK]: offline }
    const calls = await open('/agenda', routes)
    expect(screen.getByRole('alert').textContent).toMatch(/senza connessione/)
    tap('Riprova')
    await vi.waitFor(() => expect(calls.filter(({ route }) => route === WEEK)).toHaveLength(2))
  })

  it('reads the events again when the app comes back, and keeps them if that fails', async () => {
    let answer: () => Response | Promise<Response> = () => Response.json({ occurrences })
    await open('/agenda', { [WEEK]: () => answer() })
    answer = () => Response.json({ occurrences: [{ ...occurrence, title: 'Oculista' }] })
    fireEvent(document, new Event('visibilitychange'))
    expect(await screen.findByText('Oculista')).toBeTruthy()
    answer = offline
    await act(async () => void fireEvent(document, new Event('visibilitychange')))
    expect(screen.getByText('Oculista')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it.each(['/agenda/2026-02-30', '/agenda/altro', '/agenda/evento', '/agenda/evento/e1', '/agenda/nuovo/altro', '/agenda/2026-12-26/altro'])(
    '%s is not a page',
    async (address) => {
      await open(address)
      expect(title()).toBe('Pagina non trovata')
    },
  )
})

describe('new event', () => {
  it('asks what, when, who, and saves', async () => {
    const calls = await open('/agenda', { 'POST /events': { id: 'e9' } })
    tap('Aggiungi evento')
    expect(title()).toBe('Nuovo evento')
    expect(screen.getAllByRole('group').map((g) => g.getAttribute('aria-label') ?? document.getElementById(g.getAttribute('aria-labelledby')!)!.textContent)).toEqual([
      'Quando', 'Si ripete', 'Chi',
    ])
    expect(pressed('Quando')).toEqual(['Oggi'])
    // Who uses the device is already chosen; Anna, who was removed, is not offered.
    expect(within(screen.getByRole('group', { name: 'Chi' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['MMarta', 'LLuca'])
    expect(pressed('Chi')).toEqual(['MMarta'])

    type('Cosa', 'Pediatra')
    tap('Domani')
    type('Ora', '17:00')
    tap('Luca')
    tap('Marta')
    tap('Salva evento')
    await vi.waitFor(() => expect(path()).toBe('/agenda/2026-12-27'))
    expect(sent(calls, 'POST')).toEqual([
      {
        route: 'POST /events',
        body: { id: saveId, title: 'Pediatra', date: '2026-12-27', time: '17:00', repeat: null, repeatUntil: null, memberIds: ['m2'] },
      },
    ])
  })

  it('sends the same id when it is tapped again', async () => {
    const calls = await open('/agenda/nuovo', { 'POST /events': offline })
    type('Cosa', 'Pediatra')
    tap('Salva evento')
    expect((await screen.findByRole('alert')).textContent).toMatch(/senza connessione/)
    tap('Salva evento')
    await vi.waitFor(() => expect(sent(calls, 'POST')).toHaveLength(2))
    const [first, second] = sent(calls, 'POST').map(({ body }) => body as { id: string })
    expect(first!.id).toEqual(saveId)
    expect(second!.id).toBe(first!.id)
  })

  it('takes any day, all-day events and a recurrence with an end', async () => {
    const calls = await open('/agenda/nuovo', { 'POST /events': { id: 'e9' } })
    type('Cosa', 'Affitto')
    expect(screen.queryByLabelText('Giorno')).toBeNull()
    tap('Scegli')
    type('Giorno', '2027-01-31')
    fireEvent.click(screen.getByLabelText('Tutto il giorno'))
    expect(screen.queryByLabelText('Ora')).toBeNull()
    expect(screen.queryByLabelText('Fino al (facoltativo)')).toBeNull()
    tap('Ogni mese')
    expect(screen.getByText(/mesi che non hanno il giorno 31/)).toBeTruthy()
    type('Fino al (facoltativo)', '2027-12-31')
    tap('Salva evento')
    await vi.waitFor(() => expect(path()).toBe('/agenda/2027-01-31'))
    expect(sent(calls, 'POST')[0]!.body).toEqual({
      id: saveId, title: 'Affitto', date: '2027-01-31', time: null, repeat: 'monthly', repeatUntil: '2027-12-31', memberIds: ['m1'],
    })
  })

  it('forgets the end when the event does not repeat after all', async () => {
    const calls = await open('/agenda/nuovo', { 'POST /events': { id: 'e9' } })
    tap('Ogni giorno')
    type('Fino al (facoltativo)', '2027-12-31')
    tap('Mai')
    tap('Salva evento')
    await vi.waitFor(() => expect(sent(calls, 'POST')[0]!.body).toMatchObject({ repeat: null, repeatUntil: null }))
  })

  it('starts from the day shown in the list', async () => {
    await open('/agenda/2026-12-29')
    tap('Aggiungi evento')
    expect(path()).toBe('/agenda/nuovo/2026-12-29')
    expect(pressed('Quando')).toEqual(['Scegli'])
    expect(screen.getByLabelText<HTMLInputElement>('Giorno').value).toBe('2026-12-29')
  })

  it.each([
    ['invalid_title', /Scrivi/],
    ['invalid_time', /Scegli l’ora/],
    ['no_members', /almeno una persona/],
    ['invalid_repeat_end', /fine/],
    ['event_already_saved', /già stato salvato.*qualcuno l’ha cambiato/],
  ])('explains %s and keeps what was typed', async (code, message) => {
    await open('/agenda/nuovo', { 'POST /events': failure(400, code) })
    type('Cosa', 'Pediatra')
    tap('Salva evento')
    expect((await screen.findByRole('alert')).textContent).toMatch(message)
    expect(screen.getByLabelText<HTMLInputElement>('Cosa').value).toBe('Pediatra')
  })
})

describe('event page', () => {
  it('tells when, how often and who', async () => {
    await open('/agenda')
    fireEvent.click(screen.getByRole('link', { name: /Nuoto/ }))
    expect(path()).toBe('/agenda/evento/e2/2026-12-28')
    expect(await screen.findByRole('heading', { name: 'Nuoto' })).toBeTruthy()
    expect(screen.getByText('Lunedì 28 dicembre 2026, ore 17:00')).toBeTruthy()
    expect(screen.getByText('Ogni settimana, fino al 1 marzo 2027')).toBeTruthy()
    expect(screen.getByText('Anna')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Indietro' }).getAttribute('href')).toBe('/agenda/2026-12-28')
  })

  it.each([
    ['2027-03-08', 'Ogni settimana, fino all’8 marzo 2027'],
    ['2027-03-11', 'Ogni settimana, fino all’11 marzo 2027'],
    [null, 'Ogni settimana'],
  ])('writes the end %s in good Italian', async (repeatUntil, label) => {
    await open('/agenda/evento/e2/2026-12-28', { [ON_SERIES]: { ...series, repeatUntil } })
    expect(screen.getByText(label)).toBeTruthy()
  })

  it('says when the event is gone', async () => {
    await open('/agenda/evento/e2/2026-12-28', { [ON_SERIES]: failure(404, 'event_not_found') })
    expect(screen.getByRole('alert').textContent).toMatch(/non c’è più/)
    tap('Vai all’agenda')
    expect(path()).toBe('/agenda')
  })

  it('changes a single event without asking which one', async () => {
    const calls = await open('/agenda/evento/e1/2026-12-26', { 'PUT /events/e1': noContent })
    tap('Modifica')
    await settled()
    expect(title()).toBe('Modifica evento')
    expect(pressed('Quando')).toEqual(['Oggi'])
    type('Cosa', 'Oculista')
    tap('Domani')
    tap('Salva evento')
    await vi.waitFor(() => expect(path()).toBe('/agenda/2026-12-27'))
    expect(sent(calls, 'PUT')).toEqual([
      {
        route: 'PUT /events/e1',
        body: { title: 'Oculista', date: '2026-12-27', time: '12:45', repeat: null, repeatUntil: null, memberIds: ['m2'], version: 3, saveId },
      },
    ])
  })

  it('changes only one occurrence, which then does not repeat', async () => {
    const calls = await open('/agenda/evento/e2/2026-12-28', { 'PUT /events/e2/occurrences/2026-12-28': { id: 'e9' } })
    tap('Modifica')
    await settled()
    tap('Solo lunedì 28 dicembre')
    await settled()
    expect(screen.queryByRole('group', { name: 'Si ripete' })).toBeNull()
    expect(screen.getByLabelText<HTMLInputElement>('Giorno').value).toBe('2026-12-28')
    type('Ora', '18:30')
    tap('Salva evento')
    await vi.waitFor(() => expect(path()).toBe('/agenda/2026-12-28'))
    // Anna was removed from the family, so she is not saved again.
    expect(sent(calls, 'PUT')).toEqual([
      {
        route: 'PUT /events/e2/occurrences/2026-12-28',
        body: { title: 'Nuoto', date: '2026-12-28', time: '18:30', repeat: null, repeatUntil: null, memberIds: ['m2'], version: 3, saveId },
      },
    ])
  })

  it('keeps somebody this phone does not know yet, until they are taken out', async () => {
    const calls = await open('/agenda/evento/e2/2026-12-28/modifica/tutte', {
      [ON_SERIES]: { ...series, memberIds: ['m2', 'm3', 'm7'] }, 'PUT /events/e2': offline,
    })
    // Anna was removed: she is not offered, and is not saved again.
    expect(pressed('Chi')).toEqual(['LLuca', 'QQualcuno'])
    tap('Salva evento')
    await screen.findByRole('alert')
    tap('Qualcuno')
    tap('Salva evento')
    await vi.waitFor(() => expect(sent(calls, 'PUT')).toHaveLength(2))
    expect(sent(calls, 'PUT').map(({ body }) => (body as { memberIds: string[] }).memberIds)).toEqual([['m2', 'm7'], ['m2']])
  })

  it('changes every occurrence, from the first day of the series', async () => {
    const calls = await open('/agenda/evento/e2/2026-12-28', { 'PUT /events/e2': noContent })
    tap('Modifica')
    await settled()
    tap('Tutte le volte')
    await settled()
    expect(screen.getByLabelText<HTMLInputElement>('Primo giorno').value).toBe('2026-12-07')
    expect(pressed('Si ripete')).toEqual(['Ogni settimana'])
    type('Cosa', 'Corsa')
    tap('Salva evento')
    // Back to the day it was opened from: the first one may be months ago.
    await vi.waitFor(() => expect(path()).toBe('/agenda/2026-12-28'))
    expect(sent(calls, 'PUT')).toEqual([
      { route: 'PUT /events/e2', body: { ...series, id: undefined, title: 'Corsa', memberIds: ['m2'], saveId } },
    ])
  })

  it('shows the first day of a series even when it is today, without the choices for a new event', async () => {
    await open('/agenda/evento/e2/2026-12-28/modifica/tutte', { [ON_SERIES]: { ...series, date: '2026-12-26' } })
    expect(screen.getByLabelText<HTMLInputElement>('Primo giorno').value).toBe('2026-12-26')
    expect(screen.queryByRole('group', { name: 'Quando' })).toBeNull()
    for (const name of ['Oggi', 'Domani', 'Scegli']) expect(screen.queryByRole('button', { name })).toBeNull()
    type('Primo giorno', '2026-12-27')
    expect(screen.getByLabelText<HTMLInputElement>('Primo giorno').value).toBe('2026-12-27')
  })

  describe('warns that the cancelled days come back', () => {
    const warning = () => screen.queryByText(/tornano in agenda/)
    const change = (repeat: string) =>
      open('/agenda/evento/e2/2026-12-28/modifica/tutte', { [ON_SERIES]: { ...series, repeat, repeatUntil: null } })

    it.each(['weekly', 'daily'])('not when a %s series is moved: they move too', async (repeat) => {
      await change(repeat)
      type('Primo giorno', '2026-12-08')
      expect(warning()).toBeNull()
    })

    it.each(['monthly', 'yearly'])('when a %s series is moved', async (repeat) => {
      await change(repeat)
      expect(warning()).toBeNull()
      type('Primo giorno', '2026-12-08')
      expect(warning()).toBeTruthy()
      type('Primo giorno', series.date)
      expect(warning()).toBeNull()
    })

    it('when it repeats in another way, but not when it stops', async () => {
      await change('weekly')
      tap('Ogni mese')
      expect(warning()).toBeTruthy()
      tap('Mai')
      expect(warning()).toBeNull()
      tap('Ogni settimana')
      expect(warning()).toBeNull()
    })

    it('never for a new event', async () => {
      await open('/agenda/nuovo')
      tap('Ogni mese')
      tap('Domani')
      expect(warning()).toBeNull()
    })
  })

  it('opens the form on the event as it is now', async () => {
    let saved: object = series
    await open('/agenda/evento/e2/2026-12-28', { [ON_SERIES]: () => Response.json(saved) })
    tap('Modifica')
    await settled()
    saved = { ...series, title: 'Tennis', version: 4 }
    tap('Tutte le volte')
    await settled()
    expect(value('Cosa')).toBe('Tennis')
  })

  it.each([
    ['e1/2026-12-26/modifica', 'PUT /events/e1', 'GET /events/e1', single],
    ['e2/2026-12-28/modifica/tutte', 'PUT /events/e2', 'GET /events/e2', series],
    ['e2/2026-12-28/modifica/questa', 'PUT /events/e2/occurrences/2026-12-28', ON_SERIES, series],
  ])('%s says that somebody else changed it, and starts again from there', async (address, put, get, event) => {
    let saved: object = event
    let answer: () => Response = failure(409, 'event_changed')
    const calls = await open(`/agenda/evento/${address}`, { [get]: () => Response.json(saved), [put]: () => answer() })
    type('Cosa', 'Corsa')
    saved = { ...event, title: 'Tennis', version: 4 }
    tap('Salva evento')
    expect((await screen.findByRole('alert')).textContent).toMatch(/qualcuno ha cambiato questo evento.*non è stata salvata/)
    expect(value('Cosa')).toBe('Tennis')
    answer = noContent
    tap('Salva evento')
    await vi.waitFor(() => expect(path()).toMatch(/^\/agenda\/2026-12-2[68]$/))
    expect(sent(calls, 'PUT').map(({ body }) => body)).toMatchObject([{ title: 'Corsa', version: 3 }, { title: 'Tennis', version: 4 }])
  })

  it('goes on from the new day when somebody else moved the event', async () => {
    let answer: () => Response = failure(409, 'event_changed')
    await open('/agenda/evento/e1/2026-12-26/modifica', {
      'GET /events/e1': { ...single, date: '2026-12-30', version: 4 }, 'PUT /events/e1': () => answer(),
    })
    tap('Salva evento')
    await screen.findByRole('alert')
    expect(value('Giorno')).toBe('2026-12-30')
    expect(screen.getByRole('link', { name: 'Indietro' }).getAttribute('href')).toBe('/agenda/evento/e1/2026-12-30')
    answer = noContent
    tap('Salva evento')
    await vi.waitFor(() => expect(path()).toBe('/agenda/2026-12-30'))
  })

  it('changes the whole event when the series has become a single one', async () => {
    let saved: object = series
    let answer: () => Response = failure(409, 'event_changed')
    const calls = await open('/agenda/evento/e2/2026-12-28/modifica/questa', {
      [ON_SERIES]: () => Response.json(saved), 'PUT /events/e2/occurrences/2026-12-28': () => answer(), 'PUT /events/e2': noContent,
    })
    saved = { ...series, date: '2026-12-28', repeat: null, repeatUntil: null, version: 4 }
    tap('Salva evento')
    await screen.findByRole('alert')
    answer = noContent
    tap('Salva evento')
    await vi.waitFor(() => expect(path()).toBe('/agenda/2026-12-28'))
    expect(sent(calls, 'PUT').map(({ route }) => route)).toEqual(['PUT /events/e2/occurrences/2026-12-28', 'PUT /events/e2'])
  })

  it.each([
    ['e1/2026-12-26', 'Sì, elimina', 'DELETE /events/e1'],
    ['e2/2026-12-28', 'Tutte le volte', 'DELETE /events/e2'],
  ])('%s counts as deleted when it is gone already: %s', async (address, choice, route) => {
    await open(`/agenda/evento/${address}/elimina`, { [route]: failure(404, 'event_not_found') })
    tap(choice)
    await vi.waitFor(() => expect(path()).toBe(`/agenda/${address.slice(3)}`))
  })

  it('does not say that one occurrence is deleted when it is not on that day: it may have been moved', async () => {
    await open('/agenda/evento/e2/2026-12-28/elimina', { 'DELETE /events/e2/occurrences/2026-12-28': failure(404, 'event_not_found') })
    tap('Solo lunedì 28 dicembre')
    expect((await screen.findByRole('alert')).textContent).toMatch(/non è più in questo giorno.*eliminato.*spostato.*Controlla l’agenda/)
    expect(path()).toBe('/agenda/evento/e2/2026-12-28/elimina')
    tap('Vai all’agenda')
    expect(path()).toBe('/agenda/2026-12-28')
  })

  it('says when one occurrence could not be deleted, and tries again', async () => {
    let answer: () => Response | Promise<Response> = offline
    await open('/agenda/evento/e2/2026-12-28/elimina', { 'DELETE /events/e2/occurrences/2026-12-28': () => answer() })
    tap('Solo lunedì 28 dicembre')
    expect((await screen.findByRole('alert')).textContent).toMatch(/senza connessione/)
    answer = noContent
    tap('Solo lunedì 28 dicembre')
    await vi.waitFor(() => expect(path()).toBe('/agenda/2026-12-28'))
  })

  it.each([
    ['/agenda/nuovo', 'POST /events'],
    ['/agenda/evento/e1/2026-12-26/modifica', 'PUT /events/e1'],
  ])('%s does not wait for an answer for ever', async (address, route) => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    await open(address, { [route]: noContent })
    timeout.mockClear()
    const fetch = vi.spyOn(globalThis, 'fetch')
    tap('Salva evento')
    const [method, url] = route.split(' ')
    const signal = expect.any(AbortSignal)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith(`/api${url}`, expect.objectContaining({ method, signal })))
    expect(timeout).toHaveBeenCalledWith(10_000)
  })

  it.each([
    ['/agenda/nuovo', 'Salva evento', 'POST', '/events'],
    ['/agenda/evento/e1/2026-12-26/modifica', 'Salva evento', 'PUT', '/events/e1'],
    ['/agenda/evento/e2/2026-12-28/modifica/questa', 'Salva evento', 'PUT', '/events/e2/occurrences/2026-12-28'],
    ['/agenda/evento/e1/2026-12-26/elimina', 'Sì, elimina', 'DELETE', '/events/e1'],
    ['/agenda/collega', 'Crea link', 'POST', '/calendar-link'],
  ])('%s says which family is on screen when it saves', async (address, button, method, route) => {
    await open(address, { [`${method} ${route}`]: { id: 'e9', token }, 'GET /calendar-link': { active: false } })
    const fetch = vi.spyOn(globalThis, 'fetch')
    tap(button)
    const headers = expect.objectContaining({ 'X-Family-Id': 'f1' })
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith(`/api${route}`, expect.objectContaining({ method, headers })))
  })

  it('deletes a single event after a confirmation', async () => {
    const calls = await open('/agenda/evento/e1/2026-12-26', { 'DELETE /events/e1': noContent })
    tap('Elimina')
    expect(screen.getByText('Eliminare “Dentista”?')).toBeTruthy()
    expect(sent(calls, 'DELETE')).toEqual([])
    tap('Sì, elimina')
    await vi.waitFor(() => expect(path()).toBe('/agenda/2026-12-26'))
    expect(sent(calls, 'DELETE').map(({ route }) => route)).toEqual(['DELETE /events/e1'])
  })

  it.each([
    ['Solo lunedì 28 dicembre', 'DELETE /events/e2/occurrences/2026-12-28'],
    ['Tutte le volte', 'DELETE /events/e2'],
  ])('deletes %s of a series', async (choice, route) => {
    const calls = await open('/agenda/evento/e2/2026-12-28', { [route]: noContent })
    tap('Elimina')
    tap(choice)
    await vi.waitFor(() => expect(path()).toBe('/agenda/2026-12-28'))
    expect(sent(calls, 'DELETE').map((call) => call.route)).toEqual([route])
  })
})

describe('calendar link', () => {
  const LINK = 'POST /calendar-link'

  it('is created, copied and explained', async () => {
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', { userAgent: '', clipboard: { writeText } })
    await open('/agenda', { 'GET /calendar-link': { active: false }, [LINK]: { token } })
    tap('Collega Google o Apple Calendar')
    expect(path()).toBe('/agenda/collega')
    fireEvent.click(await screen.findByRole('button', { name: 'Crea link' }))
    const url = `${window.location.origin}/api/ics/${token}`
    expect((await screen.findByLabelText<HTMLInputElement>('Link del calendario')).value).toBe(url)
    for (const name of ['Google Calendar', 'Apple Calendar']) expect(screen.getByRole('heading', { name })).toBeTruthy()
    tap('Copia link')
    expect(await screen.findByText('Link copiato.')).toBeTruthy()
    expect(writeText).toHaveBeenCalledWith(url)
    // The address of the page, which stays in the history, does not have it.
    expect(window.location.href).not.toContain(token)
  })

  it('says why a connected calendar may have stopped', async () => {
    await open('/agenda/collega', { 'GET /calendar-link': { active: false } })
    expect(screen.getByText(/non si aggiorna più.*collegalo di nuovo/)).toBeTruthy()
  })

  it('is replaced only after a warning', async () => {
    const calls = await open('/agenda/collega', { 'GET /calendar-link': { active: true }, [LINK]: { token } })
    tap('Crea un nuovo link')
    expect(screen.getByText(/quello di prima smette di funzionare/)).toBeTruthy()
    tap('Annulla')
    expect(sent(calls, 'POST')).toEqual([])
    tap('Crea un nuovo link')
    tap('Sì, crea un nuovo link')
    expect(await screen.findByLabelText('Link del calendario')).toBeTruthy()
  })

  it('explains a failure', async () => {
    await open('/agenda/collega', { 'GET /calendar-link': { active: false }, [LINK]: offline })
    tap('Crea link')
    expect((await screen.findByRole('alert')).textContent).toMatch(/senza connessione/)
  })
})
