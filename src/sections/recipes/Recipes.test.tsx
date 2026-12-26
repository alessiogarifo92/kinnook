import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../../app/App.tsx'
import * as update from '../../lib/update.ts'
import { navigate } from '../../app/router.tsx'
import { MAX_NAME, MAX_QTY } from '../shopping/limits.ts'
import { failure, me, noContent, offline, stubApi } from '../../test/api.ts'

type Routes = Parameters<typeof stubApi>[0]

const norma = {
  id: 'r1', title: 'Pasta alla Norma', servings: 4, steps: 'Friggi le melanzane.\nPrepara il sugo.',
  ingredients: [{ name: 'Melanzane', qty: '2' }, { name: 'Ricotta salata', qty: '100 g' }, { name: 'Basilico', qty: null }], version: 3,
}
const bare = { id: 'r2', title: 'Torta di mele', servings: null, steps: '', ingredients: [], version: 1 }
const ONE = 'GET /recipes/r1'
const TO_LIST = 'POST /recipes/r1/to-list'

const settled = () => vi.waitFor(() => expect(screen.queryByText('Un momento…')).toBeNull())

async function open(path: string, routes: Routes = {}) {
  const calls = stubApi({
    'GET /me': me,
    'GET /recipes': [bare, norma, { id: 'r3', title: 'Èclair', servings: 1 }].map(({ id, title, servings }) => ({ id, title, servings })),
    'GET /items': [],
    [ONE]: norma,
    'GET /recipes/r2': bare,
    ...routes,
  })
  window.history.replaceState(null, '', path)
  render(<App />)
  await settled()
  return calls
}
const title = () => screen.getByRole('heading', { level: 1 }).textContent
const headings = () => screen.queryAllByRole('heading', { level: 2 }).map((h) => h.textContent)
const rows = () => screen.queryAllByRole('listitem').map((row) => row.textContent)
const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const value = (label: string) => screen.getByLabelText<HTMLInputElement | HTMLTextAreaElement>(label).value
const names = () => screen.queryAllByLabelText<HTMLInputElement>(/^Ingrediente \d+$/).map((input) => input.value)
const enter = (label: string) => fireEvent.keyDown(screen.getByLabelText(label), { key: 'Enter' })
const focused = () => document.activeElement?.getAttribute('aria-label')
const sent = (calls: Awaited<ReturnType<typeof open>>, route: string) => calls.filter((call) => call.route === route).map(({ body }) => body)
const path = () => window.location.pathname
const alert = async () => (await screen.findByRole('alert')).textContent

describe('list', () => {
  it('shows the recipes in alphabetical order, each leading to its page', async () => {
    await open('/ricette')
    expect(title()).toBe('Ricette')
    expect(headings()).toEqual(['Di famiglia'])
    expect(rows()).toEqual(['Èclair1 persona', 'Pasta alla Norma4 persone', 'Torta di mele'])
    fireEvent.click(screen.getByRole('link', { name: /Norma/ }))
    expect(path()).toBe('/ricette/r1')
    await settled()
    expect(title()).toBe('Pasta alla Norma')
  })

  it('says what to do when there is none', async () => {
    await open('/ricette', { 'GET /recipes': [] })
    expect(headings()).toEqual(['Nessuna ricetta'])
    tap('Aggiungi ricetta')
    expect(path()).toBe('/ricette/nuova')
  })

  it('can be asked again when it does not arrive', async () => {
    let answer: () => Response | Promise<Response> = offline
    await open('/ricette', { 'GET /recipes': () => answer() })
    expect(await alert()).toContain('senza connessione')
    answer = () => Response.json([norma])
    tap('Riprova')
    expect(await screen.findByRole('link', { name: /Norma/ })).toBeTruthy()
  })
})

describe('recipe', () => {
  it('shows ingredients and steps', async () => {
    await open('/ricette/r1')
    expect(headings()).toEqual(['Ingredienti per 4', 'Come si fa'])
    expect(rows()).toEqual(['Melanzane2', 'Ricotta salata100 g', 'Basilico'])
    const steps = [...document.querySelectorAll('.recipe-steps p')].map((p) => p.textContent)
    expect(steps).toEqual(norma.steps.split('\n'))
  })

  it('has a paragraph for each step, whatever the empty lines', async () => {
    await open('/ricette/r1', { [ONE]: { ...norma, steps: 'Uno.\n\n  \nDue.\n' } })
    expect([...document.querySelectorAll('.recipe-steps p')].map((p) => p.textContent)).toEqual(['Uno.', 'Due.'])
  })

  it('without ingredients has nothing to add to the shopping list', async () => {
    await open('/ricette/r2')
    expect(headings()).toEqual([])
    expect(screen.queryByRole('button', { name: 'Aggiungi alla spesa' })).toBeNull()
    tap('Modifica')
    expect(path()).toBe('/ricette/r2/modifica')
  })

  it('that is gone leads back to the list', async () => {
    await open('/ricette/r1', { [ONE]: failure(404, 'recipe_not_found') })
    expect(await alert()).toBe('Questa ricetta non c’è più.')
    tap('Vai alle ricette')
    expect(path()).toBe('/ricette')
  })

  it.each(['/ricette/r1/altro', '/ricette/r1/modifica/altro', '/ricette/r2/spesa'])('has no page %s', async (address) => {
    await open(address)
    expect(title()).toBe('Pagina non trovata')
  })
})

describe('new recipe', () => {
  it('is sent with its ingredients, without the empty rows', async () => {
    const calls = await open('/ricette/nuova', { 'POST /recipes': noContent })
    type('Nome', 'Frittata')
    tap('4')
    type('Ingrediente 1', 'Uova')
    type('Quantità 1', '6')
    tap('Aggiungi ingrediente')
    tap('Aggiungi ingrediente')
    type('Ingrediente 3', 'Sale')
    type('Come si fa (facoltativo)', 'Sbatti le uova.\nCuoci.')
    tap('Salva ricetta')
    await vi.waitFor(() => expect(path()).toBe('/ricette'))
    expect(sent(calls, 'POST /recipes')).toEqual([
      {
        id: expect.any(String), title: 'Frittata', servings: 4, steps: 'Sbatti le uova.\nCuoci.',
        ingredients: [{ name: 'Uova', qty: '6' }, { name: 'Sale', qty: '' }],
      },
    ])
  })

  it('keeps its id when it is sent again', async () => {
    let answer: () => Response | Promise<Response> = offline
    const calls = await open('/ricette/nuova', { 'POST /recipes': () => answer() })
    type('Nome', 'Frittata')
    tap('Salva ricetta')
    expect(await alert()).toContain('senza connessione')
    expect(value('Nome')).toBe('Frittata')
    answer = noContent
    tap('Salva ricetta')
    await vi.waitFor(() => expect(path()).toBe('/ricette'))
    const [first, second] = sent(calls, 'POST /recipes')
    expect(second).toEqual(first)
  })

  it('says when somebody changed it before it was sent again, and keeps what was typed', async () => {
    await open('/ricette/nuova', { 'POST /recipes': failure(409, 'recipe_already_saved') })
    type('Nome', 'Frittata')
    tap('Salva ricetta')
    expect(await alert()).toMatch(/già stata salvata.*qualcuno l’ha cambiata/)
    expect(value('Nome')).toBe('Frittata')
  })

  it.each([
    ['/ricette/nuova', 'POST', '/recipes'],
    ['/ricette/r1/modifica', 'PUT', '/recipes/r1'],
  ])('%s does not wait for an answer for ever', async (address, method, url) => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    await open(address, { [`${method} ${url}`]: noContent })
    timeout.mockClear()
    const fetch = vi.spyOn(globalThis, 'fetch')
    tap('Salva ricetta')
    const signal = expect.any(AbortSignal)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith(`/api${url}`, expect.objectContaining({ method, signal })))
    expect(timeout).toHaveBeenCalledWith(10_000)
  })

  it('takes no more letters than an item of the shopping list', async () => {
    await open('/ricette/nuova')
    const [name, qty] = ['Ingrediente 1', 'Quantità 1'].map((label) => screen.getByLabelText<HTMLInputElement>(label))
    expect([name!.maxLength, qty!.maxLength]).toEqual([MAX_NAME, MAX_QTY])
  })

  it('asks for how many people it is, if the member wants to say it', async () => {
    const calls = await open('/ricette/nuova', { 'POST /recipes': failure(400, 'invalid_servings') })
    const send = async (count: number) => {
      tap('Salva ricetta')
      await vi.waitFor(() => expect(sent(calls, 'POST /recipes')).toHaveLength(count))
      await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Salva ricetta' })).toBeTruthy())
      return (sent(calls, 'POST /recipes').at(-1) as { servings: unknown }).servings
    }
    expect(await send(1)).toBeNull()
    tap('Altro')
    // Nothing that the server would take for "not said".
    expect(await send(2)).toBe(0)
    expect(await alert()).toBe('Scrivi per quante persone è, da 1 a 99.')
    type('Quante persone', '2,5')
    expect(await send(3)).toBe(0)
    type('Quante persone', ' 12 ')
    expect(await send(4)).toBe(12)
    tap('6')
    expect(await send(5)).toBe(6)
    tap('6')
    expect(await send(6)).toBeNull()
  })

  it('goes on to the next field with Enter, and to a new row after a quantity', async () => {
    const calls = await open('/ricette/nuova', { 'POST /recipes': noContent })
    type('Ingrediente 1', 'Uova')
    enter('Ingrediente 1')
    expect(focused()).toBe('Quantità 1')
    enter('Quantità 1')
    expect(focused()).toBe('Ingrediente 2')
    type('Ingrediente 2', 'Sale')
    // From a row in the middle, the new one comes right after it.
    enter('Quantità 1')
    expect(focused()).toBe('Ingrediente 2')
    expect(names()).toEqual(['Uova', '', 'Sale'])
    expect(sent(calls, 'POST /recipes')).toEqual([])
  })

  it('stops at fifty ingredients', async () => {
    await open('/ricette/nuova')
    for (let i = 1; i < 50; i++) tap('Aggiungi ingrediente')
    expect(names()).toHaveLength(50)
    expect(screen.queryByRole('button', { name: 'Aggiungi ingrediente' })).toBeNull()
    enter('Quantità 50')
    expect(names()).toHaveLength(50)
  })
})

describe('changes', () => {
  it('start from what is saved, and show the recipe again', async () => {
    let saved: object = norma
    const calls = await open('/ricette/r1/modifica', { [ONE]: () => Response.json(saved), 'PUT /recipes/r1': noContent })
    expect([value('Nome'), value('Quantità 2'), value('Quantità 3'), value('Come si fa (facoltativo)')]).toEqual([norma.title, '100 g', '', norma.steps])
    expect(screen.getByRole('button', { name: '4', pressed: true })).toBeTruthy()
    tap('Togli ingrediente 2')
    expect(names()).toEqual(['Melanzane', 'Basilico'])
    type('Nome', 'Norma leggera')
    saved = { ...norma, title: 'Norma leggera' }
    tap('Salva ricetta')
    await vi.waitFor(() => expect(title()).toBe('Norma leggera'))
    expect(path()).toBe('/ricette/r1')
    expect(sent(calls, 'PUT /recipes/r1')).toEqual([
      { title: 'Norma leggera', servings: 4, steps: norma.steps, ingredients: [{ name: 'Melanzane', qty: '2' }, { name: 'Basilico', qty: '' }], version: 3, saveId: expect.any(String) },
    ])
  })

  it('start from the recipe as it is now', async () => {
    let saved: object = norma
    await open('/ricette/r1', { [ONE]: () => Response.json(saved) })
    saved = { ...norma, title: 'Norma di Luca', version: 4 }
    tap('Modifica')
    await settled()
    expect(value('Nome')).toBe('Norma di Luca')
  })

  it('are refused when somebody else has changed the recipe, and start again from there', async () => {
    let saved: object = norma
    let answer = failure(409, 'recipe_changed')
    const calls = await open('/ricette/r1/modifica', { [ONE]: () => Response.json(saved), 'PUT /recipes/r1': () => answer() })
    type('Nome', 'Norma leggera')
    saved = { ...norma, title: 'Norma di Luca', ingredients: [], version: 4 }
    tap('Salva ricetta')
    expect(await alert()).toMatch(/qualcuno ha cambiato questa ricetta.*non è stata salvata/)
    expect([value('Nome'), names()]).toEqual(['Norma di Luca', ['']])
    answer = noContent
    tap('Salva ricetta')
    await vi.waitFor(() => expect(path()).toBe('/ricette/r1'))
    const bodies = sent(calls, 'PUT /recipes/r1') as { version: number; saveId: string }[]
    expect(bodies.map(({ version }) => version)).toEqual([3, 4])
  })

  it('count as done when the recipe to delete is gone already', async () => {
    await open('/ricette/r1/elimina', { 'DELETE /recipes/r1': failure(404, 'recipe_not_found') })
    tap('Sì, elimina')
    await vi.waitFor(() => expect(path()).toBe('/ricette'))
  })

  it('show a number of people that has no button', async () => {
    await open('/ricette/r1/modifica', { [ONE]: { ...norma, servings: 5 } })
    expect(value('Quante persone')).toBe('5')
  })

  it('delete the recipe only after asking', async () => {
    const calls = await open('/ricette/r1', { 'DELETE /recipes/r1': noContent })
    tap('Elimina')
    expect(headings()).toEqual(['Eliminare “Pasta alla Norma”?'])
    expect(sent(calls, 'DELETE /recipes/r1')).toEqual([])
    tap('Sì, elimina')
    await vi.waitFor(() => expect(path()).toBe('/ricette'))
    expect(sent(calls, 'DELETE /recipes/r1')).toHaveLength(1)
  })
})

describe('add to the shopping list', () => {
  type Sent = { items: { id: string; name: string; qty: string | null }[] }
  const box = (name: RegExp) => screen.getByRole<HTMLInputElement>('checkbox', { name })
  const checked = () => screen.getAllByRole<HTMLInputElement>('checkbox').map((input) => input.checked)

  it('sends every ingredient once, and says so', async () => {
    const calls = await open('/ricette/r1', { [TO_LIST]: noContent })
    tap('Aggiungi alla spesa')
    expect(path()).toBe('/ricette/r1/spesa')
    expect(checked()).toEqual([true, true, true])
    const button = screen.getByRole('button', { name: 'Aggiungi 3 ingredienti' })
    fireEvent.click(button)
    fireEvent.click(button)
    expect((await screen.findByRole('status')).textContent).toBe('3 ingredienti aggiunti alla spesa')
    const bodies = sent(calls, TO_LIST) as Sent[]
    expect(bodies).toHaveLength(1)
    expect(bodies[0]!.items.map(({ name, qty }) => ({ name, qty }))).toEqual(norma.ingredients)
    expect(new Set(bodies[0]!.items.map(({ id }) => id)).size).toBe(3)
    // What a third tap would do.
    tap('Vai alla spesa')
    expect(path()).toBe('/spesa')
  })

  it('sends only the chosen ones', async () => {
    const calls = await open('/ricette/r1/spesa', { [TO_LIST]: noContent })
    tap('Nessuno')
    expect(checked()).toEqual([false, false, false])
    fireEvent.click(box(/Ricotta/))
    tap('Aggiungi 1 ingrediente')
    expect((await screen.findByRole('status')).textContent).toBe('1 ingrediente aggiunto alla spesa')
    expect((sent(calls, TO_LIST) as Sent[])[0]!.items).toEqual([{ id: expect.any(String), name: 'Ricotta salata', qty: '100 g' }])
    tap('Torna alla ricetta')
    expect(path()).toBe('/ricette/r1')
    // Another time, on purpose: new ids, all chosen again.
    tap('Aggiungi alla spesa')
    expect(checked()).toEqual([true, true, true])
    tap('Aggiungi 3 ingredienti')
    await screen.findByRole('status')
    const [first, second] = sent(calls, TO_LIST) as Sent[]
    expect(second!.items.map(({ id }) => id)).not.toContain(first!.items[0]!.id)
  })

  it('chooses all or none', async () => {
    await open('/ricette/r1/spesa')
    const choice = (name: string) => within(screen.getByRole('group')).getByRole('button', { name }).getAttribute('aria-pressed')
    expect([choice('Tutti'), choice('Nessuno')]).toEqual(['true', 'false'])
    fireEvent.click(box(/Basilico/))
    expect([choice('Tutti'), choice('Nessuno')]).toEqual(['false', 'false'])
    tap('Tutti')
    expect(checked()).toEqual([true, true, true])
  })

  it('asks for at least one', async () => {
    await open('/ricette/r1/spesa', { [TO_LIST]: failure(400, 'no_ingredients') })
    tap('Nessuno')
    tap('Aggiungi alla spesa')
    expect(await alert()).toBe('Scegli almeno un ingrediente.')
  })

  it('keeps the ids and the choice when it tries again, so that nothing is added twice', async () => {
    let answer: () => Response | Promise<Response> = offline
    const calls = await open('/ricette/r1/spesa', { [TO_LIST]: () => answer() })
    fireEvent.click(box(/Ricotta/))
    tap('Aggiungi 2 ingredienti')
    expect(await alert()).toContain('senza connessione')
    // They may be in the list already: leaving one out now would say that it is not.
    expect(screen.getByText(/Forse sono già nella spesa/)).toBeTruthy()
    expect(checked()).toEqual([true, false, true])
    expect(screen.getAllByRole<HTMLInputElement>('checkbox').every((input) => input.disabled)).toBe(true)
    expect(screen.queryByRole('button', { name: 'Tutti' })).toBeNull()
    answer = noContent
    tap('Aggiungi 2 ingredienti')
    expect((await screen.findByRole('status')).textContent).toBe('2 ingredienti aggiunti alla spesa')
    const [first, second] = sent(calls, TO_LIST)
    expect(second).toEqual(first)
  })

  it('keeps them also when the page is left before the answer', async () => {
    let answer: () => Response | Promise<Response> = offline
    let saved: object = norma
    const calls = await open('/ricette/r1/spesa', { [TO_LIST]: () => answer(), [ONE]: () => Response.json(saved) })
    const hold = vi.spyOn(update, 'holdUpdate')
    const release = vi.spyOn(update, 'releaseUpdate')
    fireEvent.click(box(/Ricotta/))
    tap('Aggiungi 2 ingredienti')
    await alert()
    // Loading the app again would forget them.
    expect(hold).toHaveBeenCalledWith('to-list f1 r1')
    expect(release).not.toHaveBeenCalledWith('to-list f1 r1')
    // To another section, to see whether they are there.
    act(() => navigate('/spesa'))
    saved = { ...norma, ingredients: [{ name: 'Aglio', qty: null }] }
    act(() => navigate('/ricette/r1/spesa'))
    await settled()
    expect(screen.getByText(/Forse sono già nella spesa/)).toBeTruthy()
    expect(checked()).toEqual([true, false, true])
    answer = noContent
    tap('Aggiungi 2 ingredienti')
    await screen.findByText('2 ingredienti aggiunti alla spesa')
    const [first, second] = sent(calls, TO_LIST)
    expect(second).toEqual(first)
    expect(release).toHaveBeenCalledWith('to-list f1 r1')
    // Now it is over: the next time starts from the recipe.
    tap('Torna alla ricetta')
    tap('Aggiungi alla spesa')
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
  })

  // What was added by a lost try may have been bought in the meantime: sending it again would add nothing.
  describe('starts over some minutes after a try without an answer', () => {
    beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-26T09:00:00Z') }))
    afterEach(() => vi.useRealTimers())

    it.each([
      ['on the page left open', () => tap('Aggiungi 2 ingredienti')],
      ['when the page is opened again', () => {
        act(() => navigate('/spesa'))
        act(() => navigate('/ricette/r1/spesa'))
      }],
    ])('%s', async (_, goOn) => {
      let answer: () => Response | Promise<Response> = offline
      const calls = await open('/ricette/r1/spesa', { [TO_LIST]: () => answer() })
      fireEvent.click(box(/Ricotta/))
      tap('Aggiungi 2 ingredienti')
      await alert()
      answer = noContent
      vi.setSystemTime(new Date('2026-12-26T09:03:00Z'))
      goOn()
      expect(await screen.findByText(/Guarda nella spesa/)).toBeTruthy()
      // Nothing is sent before the member has read it.
      expect(screen.queryByRole('alert')).toBeNull()
      expect(sent(calls, TO_LIST)).toHaveLength(1)
      expect(checked()).toEqual([true, true, true])
      fireEvent.click(box(/Basilico/))
      tap('Aggiungi 2 ingredienti')
      await screen.findByText('2 ingredienti aggiunti alla spesa')
      const [first, second] = (sent(calls, TO_LIST) as Sent[]).map(({ items }) => items.map(({ id }) => id))
      expect(second!.filter((id) => first!.includes(id))).toEqual([])
    })

    it('counting from the first try', async () => {
      const calls = await open('/ricette/r1/spesa', { [TO_LIST]: offline })
      for (const minute of ['00', '01']) {
        vi.setSystemTime(new Date(`2026-12-26T09:${minute}:30Z`))
        tap('Aggiungi 3 ingredienti')
        await alert()
      }
      vi.setSystemTime(new Date('2026-12-26T09:02:45Z'))
      tap('Aggiungi 3 ingredienti')
      await screen.findByText(/Guarda nella spesa/)
      expect(sent(calls, TO_LIST)).toHaveLength(2)
    })
  })

  it('can be chosen again after a refusal, which added nothing', async () => {
    await open('/ricette/r1/spesa', { [TO_LIST]: failure(400, 'invalid_item') })
    tap('Aggiungi 3 ingredienti')
    await alert()
    fireEvent.click(box(/Ricotta/))
    expect(checked()).toEqual([true, false, true])
  })

  it('does not wait for an answer for ever', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    await open('/ricette/r1/spesa', { [TO_LIST]: noContent })
    timeout.mockClear()
    const fetch = vi.spyOn(globalThis, 'fetch')
    tap('Aggiungi 3 ingredienti')
    await screen.findByRole('status')
    expect(timeout).toHaveBeenCalledWith(10_000)
    expect(fetch).toHaveBeenCalledWith('/api/recipes/r1/to-list', expect.objectContaining({ signal: expect.any(AbortSignal) }))
  })
})
