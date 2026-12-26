import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../app/App.tsx'
import { navigate } from '../app/router.tsx'
import { failure, luca, me, offline, signedOut, stubApi } from '../test/api.ts'

const token = 'a'.repeat(43)
const newPerson = { family: 'Rossi', member: null }
type Routes = Parameters<typeof stubApi>[0]

let routes: Routes
let calls: ReturnType<typeof stubApi>
const redeems = () => calls.filter(({ route }) => route === 'POST /join')

beforeEach(() => {
  routes = { 'GET /me': signedOut, 'POST /join/preview': newPerson, 'POST /join': { ...me, member: luca } }
  calls = stubApi(routes)
})

function open(hash = '') {
  window.history.replaceState(null, '', `/entra${hash}`)
  render(<App />)
}
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const tapJoin = (name = 'Entra in famiglia') => fireEvent.click(screen.getByRole('button', { name }))

describe('from an opened link', () => {
  it('shows the family and redeems only on the tap', async () => {
    open(`#${token}`)
    expect(await screen.findByRole('heading', { name: 'Ti invita la famiglia Rossi' })).toBeTruthy()
    expect(screen.queryByLabelText('Link di invito')).toBeNull()
    expect(redeems()).toEqual([])

    type('Il tuo nome', 'Luca')
    tapJoin()
    expect(await screen.findByRole('button', { name: 'Aggiungi evento' })).toBeTruthy()
    expect(redeems()).toEqual([{ route: 'POST /join', body: { token, name: 'Luca' } }])
    expect(window.location.pathname + window.location.hash).toBe('/')
  })

  it.each([
    [failure(410, 'invite_used'), /già stato usato/],
    [failure(410, 'invite_expired'), /scaduto/],
    [failure(404, 'invite_not_found'), /non è valido/],
  ])('explains a link that cannot be used and lets paste another one', async (answer, message) => {
    routes['POST /join/preview'] = answer
    open(`#${token}`)
    expect((await screen.findByRole('alert')).textContent).toMatch(message)

    routes['POST /join/preview'] = newPerson
    type('Link di invito', 'b'.repeat(43))
    expect(await screen.findByRole('heading', { name: 'Ti invita la famiglia Rossi' })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('explains a truncated link', async () => {
    open('#abc')
    expect((await screen.findByRole('alert')).textContent).toMatch(/non è valido/)
  })

  it('can be checked again after a missing connection', async () => {
    routes['POST /join/preview'] = offline
    open(`#${token}`)
    expect((await screen.findByRole('alert')).textContent).toMatch(/senza connessione/)
    routes['POST /join/preview'] = newPerson
    fireEvent.click(screen.getByRole('button', { name: 'Riprova' }))
    expect(await screen.findByRole('heading', { name: 'Ti invita la famiglia Rossi' })).toBeTruthy()
  })

  it('explains a link that someone else used in the meantime', async () => {
    routes['POST /join'] = failure(410, 'invite_used')
    open(`#${token}`)
    await screen.findByRole('heading', { name: 'Ti invita la famiglia Rossi' })
    type('Il tuo nome', 'Luca')
    tapJoin()
    expect((await screen.findByRole('alert')).textContent).toMatch(/già stato usato.*link per rientrare/)

    // Another link can be pasted, the name is still there and the old message goes away.
    type('Link di invito', 'b'.repeat(43))
    await screen.findByRole('heading', { name: 'Ti invita la famiglia Rossi' })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByLabelText<HTMLInputElement>('Il tuo nome').value).toBe('Luca')
  })
})

describe('when joining fails', () => {
  const heading = { name: 'Ti invita la famiglia Rossi' }

  it('forgets the message when the link changes, also in the address', async () => {
    routes['POST /join'] = failure(400, 'invalid_name')
    open(`#${token}`)
    await screen.findByRole('heading', heading)
    tapJoin()
    expect((await screen.findByRole('alert')).textContent).toMatch(/Scrivi tutti i nomi/)
    act(() => navigate(`/entra#${'b'.repeat(43)}`))
    await screen.findByRole('heading', heading)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('goes on when only the answer was lost', async () => {
    routes['POST /join'] = () => {
      routes['GET /me'] = { ...me, member: luca }
      return offline()
    }
    open(`#${token}`)
    await screen.findByRole('heading', heading)
    tapJoin()
    expect(await screen.findByRole('button', { name: 'Aggiungi evento' })).toBeTruthy()
  })

  it('goes on at the second tap when the connection was lost for longer', async () => {
    open(`#${token}`)
    await screen.findByRole('heading', heading)
    routes['POST /join'] = offline
    routes['GET /me'] = offline
    tapJoin()
    expect((await screen.findByRole('alert')).textContent).toMatch(/senza connessione/)
    routes['POST /join'] = failure(410, 'invite_used')
    routes['GET /me'] = { ...me, member: luca }
    tapJoin()
    expect(await screen.findByRole('button', { name: 'Aggiungi evento' })).toBeTruthy()
  })

  it('does not take the old session of the device for a success', async () => {
    routes['GET /me'] = me
    routes['POST /join'] = failure(429, 'too_many_attempts')
    open(`#${token}`)
    await screen.findByRole('heading', heading)
    tapJoin()
    expect((await screen.findByRole('alert')).textContent).toMatch(/Troppi tentativi/)
    expect(window.location.pathname).toBe('/entra')
  })
})

describe('when joining is refused before the device knows who it is', () => {
  const heading = { name: 'Ti invita la famiglia Rossi' }

  // The session that is found afterwards is the one the device already had.
  it.each([
    ['is still loading', () => new Promise<Response>(() => {})],
    ['could not be read', offline],
  ])('does not call it a success when the session %s', async (_, before) => {
    routes['GET /me'] = before
    routes['POST /join'] = () => {
      routes['GET /me'] = me
      return failure(429, 'too_many_attempts')()
    }
    open(`#${token}`)
    await screen.findByRole('heading', heading)
    tapJoin()
    expect((await screen.findByRole('alert')).textContent).toMatch(/Troppi tentativi/)
    expect(window.location.pathname).toBe('/entra')
  })

  it('shows who the device is when the link was already used', async () => {
    routes['GET /me'] = offline
    routes['POST /join'] = () => {
      routes['GET /me'] = me
      return failure(410, 'invite_used')()
    }
    open(`#${token}`)
    await screen.findByRole('heading', heading)
    tapJoin()
    expect(await screen.findByRole('heading', { name: 'Sei già in famiglia' })).toBeTruthy()
  })
})

describe('an invite already used, on a device that is in a family', () => {
  beforeEach(() => {
    routes['GET /me'] = me
    routes['POST /join/preview'] = failure(410, 'invite_used')
  })

  it('says so when it was opened, and leads to Oggi', async () => {
    open(`#${token}`)
    expect(await screen.findByRole('heading', { name: 'Sei già in famiglia' })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Vai a Oggi' }))
    expect(await screen.findByRole('button', { name: 'Aggiungi evento' })).toBeTruthy()
  })

  it('is an ordinary error when it was pasted', async () => {
    open()
    type('Link di invito', token)
    expect((await screen.findByRole('alert')).textContent).toMatch(/già stato usato/)
  })
})

describe('from a pasted link', () => {
  it('accepts the whole message', async () => {
    open()
    type('Link di invito', `Entra! ${window.location.origin}/entra#${token}`)
    await screen.findByRole('heading', { name: 'Ti invita la famiglia Rossi' })
    type('Il tuo nome', 'Luca')
    tapJoin()
    await screen.findByRole('button', { name: 'Aggiungi evento' })
    expect(redeems()).toEqual([{ route: 'POST /join', body: { token, name: 'Luca' } }])
  })

  it('asks for the link before anything else', async () => {
    open()
    tapJoin()
    expect((await screen.findByRole('alert')).textContent).toBe('Incolla prima il link di invito.')
    type('Link di invito', 'ciao')
    tapJoin()
    expect(screen.getByRole('alert').textContent).toMatch(/non è valido/)
    expect(calls.filter(({ route }) => route.startsWith('POST'))).toEqual([])
  })
})

it('lets an existing member back in and offers to log out the other devices', async () => {
  routes['POST /join/preview'] = { family: 'Rossi', member: { name: 'Luca', color: luca.color } }
  open(`#${token}`)
  await screen.findByRole('heading', { name: 'Rientra nella famiglia Rossi' })
  expect(screen.queryByLabelText('Il tuo nome')).toBeNull()
  expect(screen.getByText(/rientrato con un link tuo, o di chi hai invitato.*nuovo link/)).toBeTruthy()
  expect(screen.getByText(/calendario smette di aggiornarsi.*collegarlo di nuovo/)).toBeTruthy()
  fireEvent.click(screen.getByRole('checkbox', { name: 'Disconnetti gli altri miei telefoni' }))
  tapJoin('Entra come Luca')
  await screen.findByRole('button', { name: 'Aggiungi evento' })
  expect(redeems()[0]!.body).toEqual({ token, logOutOthers: true })
})

it('warns a device that is already in a family', async () => {
  routes['GET /me'] = me
  open(`#${token}`)
  expect(await screen.findByText(/sei già in famiglia/)).toBeTruthy()
})

describe('install first, then paste', () => {
  const setDevice = (userAgent: string, standalone: boolean) => {
    vi.stubGlobal('navigator', { userAgent, maxTouchPoints: 5, clipboard: { writeText: vi.fn(async () => {}) } })
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: standalone && query === '(display-mode: standalone)' }))
  }

  it('is said on an iPhone in the browser, with the link to copy', async () => {
    setDevice('iPhone', false)
    open(`#${token}`)
    expect(screen.getByRole('heading', { name: 'Prima installa, poi incolla' })).toBeTruthy()
    expect(screen.getByText(/Aggiungi alla schermata Home/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Copia link' }))
    expect(await screen.findByText('Link copiato.')).toBeTruthy()
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(`${window.location.origin}/entra#${token}`)
  })

  it('points to the received message when the link cannot be copied, as this page does not show it', async () => {
    setDevice('iPhone', false)
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'))
    open(`#${token}`)
    fireEvent.click(screen.getByRole('button', { name: 'Copia link' }))
    expect(await screen.findByText(/Copialo dal messaggio/)).toBeTruthy()
  })

  it('is said on Android with its own words', () => {
    setDevice('Android', false)
    open(`#${token}`)
    expect(screen.getByText(/Installa app/)).toBeTruthy()
  })

  it('is not said inside the installed app', () => {
    setDevice('iPhone', true)
    open()
    expect(screen.queryByText(/installa/i)).toBeNull()
  })
})
