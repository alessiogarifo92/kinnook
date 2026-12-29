import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../app/App.tsx'
import { navigate } from '../app/router.tsx'
import { failure, luca, marta, me, noContent, offline, signedOut, stubApi } from '../test/api.ts'

const token = 'a'.repeat(43)
const invite = { token, expiresAt: '2026-01-08T00:00:00.000Z' }
type Routes = Parameters<typeof stubApi>[0]

async function open(path: string, routes: Routes) {
  const calls = stubApi(routes)
  window.history.replaceState(null, '', path)
  render(<App />)
  await vi.waitFor(() => expect(screen.queryByText('Un momento…')).toBeNull())
  return calls
}
const title = () => screen.getByRole('heading', { level: 1 }).textContent
const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const linkShown = async () => (await screen.findByLabelText<HTMLInputElement>('Link di invito')).value

describe('welcome', () => {
  it.each([
    ['Ho un invito', 'Entra'],
    ['Crea una famiglia', 'Nuova famiglia'],
    ['Rientra con la tua email', 'Rientra'],
  ])('%s opens %s', async (name, expected) => {
    await open('/', { 'GET /me': signedOut })
    tap(name)
    expect(title()).toBe(expected)
  })
})

const EMAIL = 'marta@example.com'
const pending = (more: object = {}) =>
  localStorage.setItem('kinnook.code', JSON.stringify({ purpose: 'recover', email: EMAIL, sentAt: Date.now(), ...more }))
const typeCode = (value = '482 913') => type('Codice di 6 cifre', value)
const alert = async () => (await screen.findByRole('alert')).textContent
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })

beforeEach(() => localStorage.clear())

describe('new family', () => {
  const fill = () => {
    type('Nome della famiglia', 'Rossi')
    type('Il tuo nome', 'Marta')
    type('La tua email', ` ${EMAIL} `)
  }

  it('is created with the code sent by email and leads to the family page', async () => {
    const calls = await open('/crea-famiglia', { 'GET /me': signedOut, 'POST /codes': noContent, 'POST /families': me })
    fill()
    tap('Mandami il codice')
    expect(await screen.findByText(EMAIL)).toBeTruthy()
    expect(window.location.pathname).toBe('/crea-famiglia/codice')
    expect(calls).toContainEqual({ route: 'POST /codes', body: { email: EMAIL, purpose: 'create' } })

    typeCode()
    tap('Crea famiglia')
    expect(await screen.findByRole('heading', { name: 'Famiglia' })).toBeTruthy()
    expect(calls).toContainEqual({
      route: 'POST /families',
      body: { email: EMAIL, code: '482913', familyName: 'Rossi', memberName: 'Marta' },
    })
    expect(localStorage.getItem('kinnook.code')).toBeNull()
  })

  it.each([
    [failure(400, 'invalid_email'), /nome@esempio/],
    [failure(429, 'too_many_codes'), /già chiesto 3 codici/],
    [failure(429, 'too_many_emails'), /Per oggi/],
    [failure(502, 'email_failed'), /Non siamo riusciti/],
    [failure(503, 'email_disabled'), /non può ancora mandare/],
    [offline, /senza connessione/],
  ])('explains why no code was sent and keeps what was typed', async (answer, message) => {
    await open('/crea-famiglia', { 'GET /me': signedOut, 'POST /codes': answer })
    fill()
    tap('Mandami il codice')
    expect(await alert()).toMatch(message)
    expect(screen.getByLabelText<HTMLInputElement>('Il tuo nome').value).toBe('Marta')
  })

  it('asks for the names before it sends a code', async () => {
    const calls = await open('/crea-famiglia', { 'GET /me': signedOut })
    fill()
    type('Il tuo nome', '  ')
    tap('Mandami il codice')
    expect(await alert()).toMatch(/Scrivi tutti i nomi/)
    expect(calls.map(({ route }) => route)).not.toContain('POST /codes')
  })

  it('cannot be sent twice', async () => {
    const calls = await open('/crea-famiglia', { 'GET /me': signedOut, 'POST /codes': () => new Promise(() => {}) })
    fill()
    tap('Mandami il codice')
    const waiting = button('Un momento…')
    expect(waiting.disabled).toBe(true)
    fireEvent.submit(waiting.form!)
    expect(calls.filter(({ route }) => route === 'POST /codes')).toHaveLength(1)
  })

  it('does not pull back who went elsewhere while the code was leaving', async () => {
    let answer: (response: Response) => void = () => {}
    const routes: Routes = { 'GET /me': signedOut, 'POST /codes': () => new Promise<Response>((resolve) => (answer = resolve)) }
    await open('/crea-famiglia', routes)
    fill()
    tap('Mandami il codice')
    act(() => navigate('/entra'))
    await act(async () => answer(noContent()))
    expect(title()).toBe('Entra')
    expect(localStorage.getItem('kinnook.code')).not.toBeNull()
  })

  it('goes back to the form, filled in, to correct the email', async () => {
    pending({ purpose: 'create', familyName: 'Rossi', memberName: 'Marta' })
    await open('/crea-famiglia/codice', { 'GET /me': signedOut })
    tap('Cambia email')
    expect(title()).toBe('Nuova famiglia')
    const values = ['Nome della famiglia', 'Il tuo nome', 'La tua email'].map((label) => screen.getByLabelText<HTMLInputElement>(label).value)
    expect(values).toEqual(['Rossi', 'Marta', EMAIL])
  })

  it('tells an iPhone to install the app first, unless it is already open from its icon', async () => {
    vi.stubGlobal('navigator', { userAgent: 'iPhone', maxTouchPoints: 5 })
    await open('/crea-famiglia', { 'GET /me': signedOut })
    expect(screen.getByText(/Aggiungi alla schermata Home.*crea lì la famiglia/)).toBeTruthy()
  })
})

describe('the code', () => {
  it.each([
    [failure(403, 'wrong_code'), /non è giusto/],
    [failure(429, 'too_many_attempts'), /Troppi tentativi/],
  ])('is refused with a reason, and can be typed again', async (answer, message) => {
    pending()
    await open('/recupero/codice', { 'GET /me': signedOut, 'POST /recovery/email': answer })
    typeCode()
    tap('Rientra')
    expect(await alert()).toMatch(message)
    expect(button('Rientra').disabled).toBe(false)
  })

  it('must have six digits', async () => {
    pending()
    const calls = await open('/recupero/codice', { 'GET /me': signedOut })
    typeCode('48291')
    tap('Rientra')
    expect(await alert()).toMatch(/6 cifre/)
    expect(calls.map(({ route }) => route)).toEqual(['GET /me'])
  })

  it('can be asked again after a minute', async () => {
    pending({ sentAt: Date.now() - 59_900 })
    const calls = await open('/recupero/codice', { 'GET /me': signedOut, 'POST /codes': noContent })
    expect(button('Manda un nuovo codice').disabled).toBe(true)
    await vi.waitFor(() => expect(button('Manda un nuovo codice').disabled).toBe(false))
    tap('Manda un nuovo codice')
    await vi.waitFor(() => expect(calls).toContainEqual({ route: 'POST /codes', body: { email: EMAIL, purpose: 'recover' } }))
    await vi.waitFor(() => expect(button('Rientra').disabled).toBe(false))
    expect(button('Manda un nuovo codice').disabled).toBe(true)
    expect(screen.getByRole('status').textContent).toMatch(/uno nuovo.*Quello di prima non vale più/)
  })

  it('marks what was typed wrong, and empties the field for a new code', async () => {
    pending({ sentAt: Date.now() - 60_000 })
    await open('/recupero/codice', { 'GET /me': signedOut, 'POST /recovery/email': failure(403, 'wrong_code'), 'POST /codes': noContent })
    const field = () => screen.getByLabelText<HTMLInputElement>('Codice di 6 cifre')
    typeCode()
    tap('Rientra')
    await alert()
    expect(field().getAttribute('aria-invalid')).toBe('true')
    tap('Manda un nuovo codice')
    await vi.waitFor(() => expect(field().value).toBe(''))
    expect(field().getAttribute('aria-invalid')).toBe('false')
  })

  it('says why another cannot be asked yet', async () => {
    pending()
    await open('/recupero/codice', { 'GET /me': signedOut })
    expect(screen.getByText(/Tra un minuto puoi chiederne un altro/)).toBeTruthy()
  })

  it('leaves its error behind, and can be reached again without a new one', async () => {
    pending({ purpose: 'create', familyName: 'Rossi', memberName: 'Marta' })
    const calls = await open('/crea-famiglia/codice', { 'GET /me': signedOut, 'POST /families': failure(403, 'wrong_code') })
    typeCode()
    tap('Crea famiglia')
    await alert()
    tap('Cambia email')
    expect(screen.queryByRole('alert')).toBeNull()
    tap('Scrivi il codice già ricevuto')
    expect(title()).toBe('Il tuo codice')
    expect(calls.map(({ route }) => route)).not.toContain('POST /codes')
  })

  it.each([
    ['/crea-famiglia', 'Crea famiglia', 'POST /families'],
    ['/recupero', 'Rientra', 'POST /recovery/email'],
  ])('on %s lets in also when the answer was lost', async (path, name, route) => {
    pending({ purpose: path === '/recupero' ? 'recover' : 'create', familyName: 'Rossi', memberName: 'Marta' })
    const routes: Routes = { 'GET /me': signedOut, [route]: offline }
    await open(`${path}/codice`, routes)
    typeCode()
    tap(name)
    expect(await alert()).toMatch(/senza connessione/)
    routes['GET /me'] = me
    tap(name)
    await vi.waitFor(() => expect(title()).toBe('Oggi'))
    expect(window.location.pathname).toBe('/')
    expect(localStorage.getItem('kinnook.code')).toBeNull()
  })

  it.each([
    ['after ten minutes', { sentAt: Date.now() - 600_000 }],
    ['asked for something else', { purpose: 'create' }],
  ])('is not waited for %s', async (_, more) => {
    pending(more)
    await open('/recupero/codice', { 'GET /me': signedOut })
    expect(title()).toBe('Rientra')
    expect(screen.getByLabelText('La tua email')).toBeTruthy()
  })
})

describe('family page', () => {
  it('lists the active members and marks who uses this device', async () => {
    await open('/famiglia', { 'GET /me': me })
    expect(screen.getByRole('heading', { name: 'Rossi' })).toBeTruthy()
    const rows = within(screen.getByRole('list')).getAllByRole('link')
    expect(rows.map((row) => row.textContent)).toEqual(['MMartaTu', 'LLuca'])
  })

  it('adds a person with a link to share', async () => {
    const share = vi.fn(async () => {})
    vi.stubGlobal('navigator', { userAgent: '', share, clipboard: { writeText: vi.fn(async () => {}) } })
    const calls = await open('/famiglia', { 'GET /me': me, 'POST /invites': invite })
    tap('Aggiungi persona')
    const url = `${window.location.origin}/entra#${token}`
    expect(await linkShown()).toBe(url)
    expect(calls).toContainEqual({ route: 'POST /invites', body: {} })

    tap('Condividi link')
    expect(share).toHaveBeenCalledWith({ text: 'Entra nella nostra famiglia su Kinnook:', url })
    tap('Copia link')
    expect(await screen.findByText('Link copiato.')).toBeTruthy()
  })

  it('copies where sharing does not exist, and says so when even that is refused', async () => {
    vi.stubGlobal('navigator', { userAgent: '', clipboard: { writeText: () => Promise.reject(new Error('denied')) } })
    await open(`/famiglia/invito#${token}`, { 'GET /me': me })
    expect(screen.queryByRole('button', { name: 'Condividi link' })).toBeNull()
    tap('Copia link')
    expect(await screen.findByText(/Tieni premuto sul link/)).toBeTruthy()
  })

  it('explains an invite that could not be created', async () => {
    await open('/famiglia', { 'GET /me': me, 'POST /invites': offline })
    tap('Aggiungi persona')
    expect((await screen.findByRole('alert')).textContent).toMatch(/senza connessione/)
  })

  it('says that a removal cancels the unused links', async () => {
    await open('/famiglia/m2', { 'GET /me': me })
    tap('Togli dalla famiglia')
    expect(screen.getByText(/link di invito non ancora usati.*creane di nuovi/)).toBeTruthy()
  })

  it('logs out only after a confirmation', async () => {
    const calls = await open('/famiglia', { 'GET /me': me, 'POST /logout': noContent })
    tap('Esci da questo telefono')
    tap('Annulla')
    tap('Esci da questo telefono')
    expect(calls.map(({ route }) => route)).not.toContain('POST /logout')
    tap('Sì, esci')
    expect(await screen.findByRole('button', { name: 'Ho un invito' })).toBeTruthy()
    expect(window.location.pathname).toBe('/')
  })

  describe('with changes to the shopping list that have not left yet', () => {
    const check = { type: 'check', id: 'i1', done: true, at: '2026-01-01T10:00:00.000Z' }
    const warning = () => screen.queryByText(/modifiche alla lista della spesa.*si perdono/)
    async function openWithChange(answer: Routes[string]) {
      localStorage.setItem('kinnook.items.f1', JSON.stringify({ items: [], loaded: true, queue: [check] }))
      const routes: Routes = { 'GET /me': me, 'PATCH /items/i1': answer, 'POST /logout': noContent }
      const calls = await open('/famiglia', routes)
      return { routes, sent: () => calls.map(({ route }) => route) }
    }

    it('sends them before it logs out', async () => {
      const { routes, sent } = await openWithChange(offline)
      routes['PATCH /items/i1'] = noContent
      tap('Esci da questo telefono')
      tap('Sì, esci')
      expect(await screen.findByRole('button', { name: 'Ho un invito' })).toBeTruthy()
      expect(sent().filter((route) => route !== 'GET /me')).toEqual(['PATCH /items/i1', 'PATCH /items/i1', 'POST /logout'])
    })

    it('warns that they will be lost before it logs out without them', async () => {
      const { sent } = await openWithChange(failure(500, 'internal_error'))
      tap('Esci da questo telefono')
      // Faster than the answer: the warning must be seen first.
      tap('Sì, esci')
      await vi.waitFor(() => expect(warning()).toBeTruthy())
      await vi.waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Sì, esci' }).disabled).toBe(false))
      expect(sent()).not.toContain('POST /logout')
      tap('Sì, esci')
      expect(await screen.findByRole('button', { name: 'Ho un invito' })).toBeTruthy()
      expect(localStorage.getItem('kinnook.items.f1')).toBeNull()
    })

    it('says nothing any more once they have left', async () => {
      const { routes } = await openWithChange(failure(500, 'internal_error'))
      tap('Esci da questo telefono')
      await vi.waitFor(() => expect(warning()).toBeTruthy())
      routes['PATCH /items/i1'] = noContent
      fireEvent(window, new Event('online'))
      await vi.waitFor(() => expect(warning()).toBeNull())
    })
  })
})

describe('member page', () => {
  it('creates a re-join link for that member', async () => {
    const calls = await open('/famiglia/m2', { 'GET /me': me, 'POST /invites': invite })
    expect(title()).toBe('Luca')
    tap('Crea link per rientrare')
    expect(await linkShown()).toContain(token)
    expect(screen.getByText(/Manda questo link a Luca/)).toBeTruthy()
    expect(calls).toContainEqual({ route: 'POST /invites', body: { memberId: 'm2' } })
  })

  it('removes a member only after a confirmation', async () => {
    const routes: Routes = { 'GET /me': me, 'DELETE /members/m2': noContent }
    const calls = await open('/famiglia/m2', routes)
    tap('Togli dalla famiglia')
    expect(screen.getByText(/Togliere Luca dalla famiglia/)).toBeTruthy()
    expect(calls.map(({ route }) => route)).not.toContain('DELETE /members/m2')

    routes['GET /me'] = { ...me, members: me.members.map((m) => (m.id === 'm2' ? { ...m, removed: true } : m)) }
    tap('Sì, togli Luca')
    await vi.waitFor(() => expect(title()).toBe('Famiglia'))
    await vi.waitFor(() => expect(screen.queryByText('Luca')).toBeNull())
  })

  it('says that this phone may be logged out by the removal, and explains it when it was', async () => {
    const routes: Routes = { 'GET /me': me, 'DELETE /members/m2': noContent }
    await open('/famiglia/m2', routes)
    tap('Togli dalla famiglia')
    expect(screen.getByText(/anche questo telefono.*nuovo link/)).toBeTruthy()
    expect(screen.getByText(/calendario smette di aggiornarsi.*collegarlo di nuovo/)).toBeTruthy()
    routes['GET /me'] = signedOut
    tap('Sì, togli Luca')
    expect((await screen.findByRole('alert')).textContent).toMatch(/non è più collegato/)
    expect(screen.getByRole('button', { name: 'Ho un invito' })).toBeTruthy()
  })

  it('does not offer to remove yourself', async () => {
    await open('/famiglia/m1', { 'GET /me': me })
    expect(title()).toBe('Marta')
    expect(screen.queryByRole('button', { name: 'Togli dalla famiglia' })).toBeNull()
  })

  it.each(['/famiglia/m3', '/famiglia/unknown', '/famiglia/invito', '/famiglia/m2/altro'])('%s is not a page', async (path) => {
    await open(path, { 'GET /me': me })
    expect(title()).toBe('Pagina non trovata')
  })
})

describe('recovery by email', () => {
  const families = [{ id: 'f1', name: 'Rossi' }, { id: 'f2', name: 'Nonni e zii' }]

  it('lets the creator back in', async () => {
    const calls = await open('/recupero', { 'GET /me': signedOut, 'POST /codes': noContent, 'POST /recovery/email': { me } })
    type('La tua email', EMAIL)
    tap('Mandami il codice')
    await screen.findByLabelText('Codice di 6 cifre')
    typeCode()
    tap('Rientra')
    await vi.waitFor(() => expect(title()).toBe('Oggi'))
    expect(calls).toContainEqual({ route: 'POST /recovery/email', body: { email: EMAIL, code: '482913', logOutOthers: false } })
  })

  it('asks which family, with the same code', async () => {
    pending()
    const routes: Routes = { 'GET /me': signedOut, 'POST /recovery/email': { families } }
    const calls = await open('/recupero/codice', routes)
    typeCode()
    fireEvent.click(screen.getByLabelText('Disconnetti gli altri miei telefoni'))
    tap('Rientra')
    await screen.findByRole('heading', { name: 'In quale famiglia vuoi rientrare?' })
    expect(button('Rientra').disabled).toBe(true)
    tap('Nonni e zii')
    routes['POST /recovery/email'] = { me }
    tap('Rientra')
    await vi.waitFor(() => expect(title()).toBe('Oggi'))
    expect(calls).toContainEqual({
      route: 'POST /recovery/email',
      body: { email: EMAIL, code: '482913', familyId: 'f2', logOutOthers: true },
    })
  })

  it('goes back to the code when it runs out while choosing', async () => {
    pending()
    const routes: Routes = { 'GET /me': signedOut, 'POST /recovery/email': { families } }
    await open('/recupero/codice', routes)
    typeCode()
    tap('Rientra')
    await screen.findByText('In quale famiglia vuoi rientrare?')
    tap('Nonni e zii')
    routes['POST /recovery/email'] = failure(403, 'wrong_code')
    tap('Rientra')
    expect(await alert()).toMatch(/non vale più/)
    expect(button('Manda un nuovo codice')).toBeTruthy()
  })

  it('says that the email has no family, and starts again', async () => {
    pending()
    await open('/recupero/codice', { 'GET /me': signedOut, 'POST /recovery/email': failure(404, 'no_family') })
    typeCode()
    tap('Rientra')
    expect(await screen.findByRole('heading', { name: 'Con questa email non c’è nessuna famiglia' })).toBeTruthy()
    expect(screen.getByText(EMAIL)).toBeTruthy()
    tap('Prova un’altra email')
    expect(screen.getByLabelText<HTMLInputElement>('La tua email').value).toBe('')
  })

  it('leads to the code of the installation', async () => {
    await open('/recupero', { 'GET /me': signedOut })
    tap('Ho un codice di recupero')
    expect(title()).toBe('Recupero')
  })
})

describe('recovery with the code of the installation', () => {
  const families = [{ id: 'f1', name: 'Rossi', members: [marta, { ...luca, removed: true }] }]

  it('gives a link for the chosen member', async () => {
    const calls = await open('/recupero/installazione', {
      'GET /me': signedOut,
      'POST /recovery': { families },
      'POST /recovery/link': invite,
    })
    type('Codice di recupero', 'segreto')
    tap('Continua')
    fireEvent.click(await screen.findByRole('button', { name: 'Marta', pressed: false }))
    tap('Crea link per rientrare')
    expect(await linkShown()).toContain(token)
    expect(calls).toContainEqual({
      route: 'POST /recovery/link',
      body: { recoverySecret: 'segreto', familyId: 'f1', memberId: 'm1' },
    })
    tap('Entra su questo telefono')
    expect(window.location.pathname + window.location.hash).toBe(`/entra#${token}`)
  })

  it('marks who was removed and says that they come back', async () => {
    await open('/recupero/installazione', { 'GET /me': signedOut, 'POST /recovery': { families } })
    tap('Continua')
    fireEvent.click(await screen.findByRole('button', { name: 'Luca (fuori dalla famiglia)' }))
    expect(screen.getByText(/Luca torna in famiglia/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Marta' }))
    expect(screen.queryByText(/torna in famiglia/)).toBeNull()
  })

  it('explains a wrong code and an empty installation', async () => {
    const routes: Routes = { 'GET /me': signedOut, 'POST /recovery': failure(403, 'wrong_recovery_secret') }
    await open('/recupero/installazione', routes)
    tap('Continua')
    expect((await screen.findByRole('alert')).textContent).toMatch(/non è giusto/)
    routes['POST /recovery'] = { families: [] }
    tap('Continua')
    expect(await screen.findByText(/Non c’è ancora nessuna famiglia/)).toBeTruthy()
  })
})
