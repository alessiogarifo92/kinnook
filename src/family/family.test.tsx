import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { App } from '../app/App.tsx'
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
    ['Nessuno riesce più a entrare?', 'Recupero'],
  ])('%s opens %s', async (name, expected) => {
    await open('/', { 'GET /me': signedOut })
    tap(name)
    expect(title()).toBe(expected)
  })
})

describe('new family', () => {
  const fill = () => {
    type('Nome della famiglia', 'Rossi')
    type('Il tuo nome', 'Marta')
    type('Codice di attivazione', 'segreto')
  }

  it('is created and leads to the family page', async () => {
    const calls = await open('/crea-famiglia', { 'GET /me': signedOut, 'POST /families': me })
    fill()
    tap('Crea famiglia')
    expect(await screen.findByRole('heading', { name: 'Famiglia' })).toBeTruthy()
    expect(calls).toContainEqual({
      route: 'POST /families',
      body: { familyName: 'Rossi', memberName: 'Marta', setupSecret: 'segreto' },
    })
  })

  it.each([
    [failure(403, 'wrong_setup_secret'), /non è giusto/],
    [failure(429, 'too_many_attempts'), /Troppi tentativi/],
    [failure(503, 'setup_disabled'), /non è configurato/],
    [offline, /senza connessione/],
  ])('explains a refusal and keeps what was typed', async (answer, message) => {
    await open('/crea-famiglia', { 'GET /me': signedOut, 'POST /families': answer })
    fill()
    tap('Crea famiglia')
    expect((await screen.findByRole('alert')).textContent).toMatch(message)
    expect(screen.getByLabelText<HTMLInputElement>('Il tuo nome').value).toBe('Marta')
  })

  it('cannot be sent twice', async () => {
    const calls = await open('/crea-famiglia', { 'GET /me': signedOut, 'POST /families': () => new Promise(() => {}) })
    fill()
    tap('Crea famiglia')
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Un momento…' })
    expect(button.disabled).toBe(true)
    fireEvent.submit(button.form!)
    expect(calls.filter(({ route }) => route === 'POST /families')).toHaveLength(1)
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

describe('recovery', () => {
  const families = [{ id: 'f1', name: 'Rossi', members: [marta, { ...luca, removed: true }] }]

  it('gives a link for the chosen member', async () => {
    const calls = await open('/recupero', {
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
    await open('/recupero', { 'GET /me': signedOut, 'POST /recovery': { families } })
    tap('Continua')
    fireEvent.click(await screen.findByRole('button', { name: 'Luca (fuori dalla famiglia)' }))
    expect(screen.getByText(/Luca torna in famiglia/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Marta' }))
    expect(screen.queryByText(/torna in famiglia/)).toBeNull()
  })

  it('explains a wrong code and an empty installation', async () => {
    const routes: Routes = { 'GET /me': signedOut, 'POST /recovery': failure(403, 'wrong_recovery_secret') }
    await open('/recupero', routes)
    tap('Continua')
    expect((await screen.findByRole('alert')).textContent).toMatch(/non è giusto/)
    routes['POST /recovery'] = { families: [] }
    tap('Continua')
    expect(await screen.findByText(/Non c’è ancora nessuna famiglia/)).toBeTruthy()
  })
})
