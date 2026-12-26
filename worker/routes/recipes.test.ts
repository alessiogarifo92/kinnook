import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { call, createMember, createTwoFamilies, type TestMember } from '../test/families.ts'

type Fields = Record<string, unknown>
type Recipe = { id: string; title: string; servings: number | null; steps: string; ingredients: { name: string; qty: string | null }[] }
type Item = { id: string; name: string; qty: string | null; aisle: string | null; done: boolean }

const norma = (change: Fields = {}) => ({
  id: crypto.randomUUID(),
  title: 'Pasta alla Norma',
  servings: 4,
  steps: 'Friggi le melanzane.\nPrepara il sugo.',
  ingredients: [{ name: 'Melanzane', qty: '2' }, { name: 'Ricotta salata', qty: '100 g' }, { name: 'Basilico', qty: null }],
  ...change,
})
const post = (by: TestMember, body: unknown) => by.call('/recipes', { method: 'POST', body })
const create = async (by: TestMember, change: Fields = {}) => {
  const body = norma(change)
  expect((await post(by, body)).status).toBe(204)
  return body.id
}
const put = (by: TestMember, id: string, change: Fields = {}) =>
  by.call(`/recipes/${id}`, { method: 'PUT', body: norma({ id: undefined, ...change }) })
const remove = (by: TestMember, id: string) => by.call(`/recipes/${id}`, { method: 'DELETE' })
const list = async (by: TestMember) => await (await by.call('/recipes')).json<Fields[]>()
const read = async (by: TestMember, id: string) => await (await by.call(`/recipes/${id}`)).json<Recipe>()
const toList = (by: TestMember, id: string, items: unknown) => by.call(`/recipes/${id}/to-list`, { method: 'POST', body: { items } })
const shopping = async (by: TestMember) => await (await by.call('/items')).json<Item[]>()
const item = (name: string, qty: string | null = null) => ({ id: crypto.randomUUID(), name, qty })
const expectError = async (res: Response, status: number, error: string) => {
  expect(await res.json()).toEqual({ error })
  expect(res.status).toBe(status)
}
const stored = (familyId: string) =>
  env.DB.prepare(
    `SELECT (SELECT count(*) FROM recipes WHERE family_id = ?1) AS recipes,
            (SELECT count(*) FROM ingredients WHERE family_id = ?1) AS ingredients`,
  )
    .bind(familyId)
    .first()

/** Marta and Luca of one family, Paolo of another. */
async function setUp() {
  const { ours: marta, theirs: paolo } = await createTwoFamilies()
  return { marta, luca: await createMember(marta.familyId, 'Luca'), paolo }
}

describe('recipes', () => {
  it('are saved with their ingredients in order, for the whole family', async () => {
    const { marta, luca } = await setUp()
    const id = await create(marta, {
      title: ' Pasta  alla Norma ',
      steps: '  Friggi le melanzane.\r\n\r\nPrepara il sugo.\n',
      ingredients: [{ name: ' Ricotta  salata ', qty: ' 100  g ' }, { name: 'Basilico', qty: '  ' }, { name: 'Aglio' }],
    })
    expect(await list(luca)).toEqual([{ id, title: 'Pasta alla Norma', servings: 4 }])
    expect(await read(luca, id)).toEqual({
      id, title: 'Pasta alla Norma', servings: 4, steps: 'Friggi le melanzane.\n\nPrepara il sugo.',
      ingredients: [{ name: 'Ricotta salata', qty: '100 g' }, { name: 'Basilico', qty: null }, { name: 'Aglio', qty: null }],
    })
  })

  it('need only a title', async () => {
    const { marta } = await setUp()
    const id = await create(marta, { servings: null, steps: '', ingredients: [] })
    expect(await read(marta, id)).toEqual({ id, title: 'Pasta alla Norma', servings: null, steps: '', ingredients: [] })
  })

  it('can be as long as the limits, and go whole to the shopping list', async () => {
    const { marta } = await setUp()
    const ingredients = Array.from({ length: 50 }, (_, i) => ({ name: `${i}`.padEnd(80, 'a'), qty: 'q'.repeat(30) }))
    const id = await create(marta, { title: 't'.repeat(80), servings: 99, steps: 's'.repeat(5000), ingredients })
    expect((await read(marta, id)).ingredients).toEqual(ingredients)
    expect((await toList(marta, id, ingredients.map(({ name, qty }) => item(name, qty)))).status).toBe(204)
    expect((await shopping(marta)).map(({ name, qty }) => ({ name, qty }))).toEqual(ingredients)
  })

  it.each([
    ['id', { id: 'a b' }, 'invalid_recipe'],
    ['id', { id: undefined }, 'invalid_recipe'],
    ['title', { title: '  ' }, 'invalid_recipe_title'],
    ['title', { title: 'a'.repeat(81) }, 'invalid_recipe_title'],
    ['title', { title: 7 }, 'invalid_recipe_title'],
    ['servings', { servings: 0 }, 'invalid_servings'],
    ['servings', { servings: 100 }, 'invalid_servings'],
    ['servings', { servings: 2.5 }, 'invalid_servings'],
    ['servings', { servings: '4' }, 'invalid_servings'],
    ['steps', { steps: 'a'.repeat(5001) }, 'invalid_steps'],
    ['steps', { steps: ['Friggi'] }, 'invalid_steps'],
    ['ingredients', { ingredients: undefined }, 'invalid_recipe'],
    ['ingredients', { ingredients: 'Aglio' }, 'invalid_recipe'],
    ['ingredients', { ingredients: Array(51).fill({ name: 'Aglio' }) }, 'too_many_ingredients'],
    ['ingredient', { ingredients: [null] }, 'invalid_ingredient'],
    ['ingredient', { ingredients: [{ name: ' ', qty: '2' }] }, 'invalid_ingredient'],
    ['ingredient', { ingredients: [{ name: 'a'.repeat(81) }] }, 'invalid_ingredient'],
    ['ingredient', { ingredients: [{ name: 'Aglio', qty: 'a'.repeat(31) }] }, 'invalid_quantity'],
    ['ingredient', { ingredients: [{ name: 'Aglio', qty: 2 }] }, 'invalid_quantity'],
  ])('refuse a wrong %s: %o', async (_, change, error) => {
    const { marta } = await setUp()
    await expectError(await post(marta, norma(change)), 400, error)
    expect(await stored(marta.familyId)).toEqual({ recipes: 0, ingredients: 0 })
  })

  it('are saved once by a double tap', async () => {
    const { marta } = await setUp()
    const body = norma()
    const statuses = (await Promise.all([post(marta, body), post(marta, body), post(marta, body)])).map(({ status }) => status)
    expect(statuses).toEqual([204, 204, 204])
    expect(await stored(marta.familyId)).toEqual({ recipes: 1, ingredients: 3 })
  })

  it('are changed with their ingredients', async () => {
    const { marta, luca } = await setUp()
    const id = await create(marta)
    const other = await create(marta)
    const change = { title: 'Norma leggera', servings: 2, steps: 'Al forno.', ingredients: [{ name: 'Basilico', qty: '1 mazzo' }] }
    expect((await put(luca, id, change)).status).toBe(204)
    expect(await read(marta, id)).toEqual({ id, ...change })
    expect((await read(marta, other)).ingredients).toHaveLength(3)

    await expectError(await put(marta, id, { title: '' }), 400, 'invalid_recipe_title')
    expect(await read(marta, id)).toEqual({ id, ...change })
  })

  it('are gone once deleted, and do not come back', async () => {
    const { marta, luca } = await setUp()
    const id = await create(marta)
    expect((await remove(luca, id)).status).toBe(204)
    expect(await list(marta)).toEqual([])
    await expectError(await marta.call(`/recipes/${id}`), 404, 'recipe_not_found')
    await expectError(await remove(marta, id), 404, 'recipe_not_found')
    await expectError(await put(marta, id), 404, 'recipe_not_found')
    await expectError(await post(marta, norma({ id })), 404, 'recipe_not_found')
    await expectError(await toList(marta, id, [item('Aglio')]), 404, 'recipe_not_found')
    expect(await shopping(marta)).toEqual([])
  })

  it('need a session', async () => {
    await expectError(await call('/recipes'), 401, 'signed_out')
    await expectError(await call('/recipes/r1/to-list', { method: 'POST', body: {} }), 401, 'signed_out')
  })
})

describe('ingredients to the shopping list', () => {
  it('are added together, after what is there already', async () => {
    const { marta, luca } = await setUp()
    const id = await create(marta)
    await marta.call('/items', { method: 'POST', body: { ...item('Latte'), at: new Date().toISOString() } })
    const chosen = [item('Melanzane', '2'), item('Basilico')]
    expect((await toList(luca, id, chosen)).status).toBe(204)
    const items = await shopping(marta)
    expect(items.map(({ name }) => name)).toEqual(['Latte', 'Melanzane', 'Basilico'])
    expect(items.slice(1)).toMatchObject(chosen.map((one) => ({ ...one, aisle: null, done: false })))
    expect(await env.DB.prepare('SELECT added_by FROM items WHERE id = ?').bind(chosen[0]!.id).first('added_by')).toBe(luca.memberId)
  })

  it('are added once by a double tap, or when sent again with one more', async () => {
    const { marta } = await setUp()
    const id = await create(marta)
    const [first, second] = [item('Melanzane', '2'), item('Basilico')]
    await Promise.all([toList(marta, id, [first]), toList(marta, id, [first])])
    expect((await toList(marta, id, [first, second])).status).toBe(204)
    expect((await shopping(marta)).map(({ name }) => name)).toEqual(['Melanzane', 'Basilico'])
    // On purpose, another time: the ids are new.
    expect((await toList(marta, id, [item('Melanzane', '2')])).status).toBe(204)
    expect(await shopping(marta)).toHaveLength(3)
  })

  it.each([
    ['nothing', [], 'no_ingredients'],
    ['no list', undefined, 'no_ingredients'],
    ['too many', Array.from({ length: 51 }, () => item('Aglio')), 'too_many_ingredients'],
    ['no id', [item('Aglio'), { name: 'Olio' }], 'invalid_item'],
    ['null', [null], 'invalid_item'],
    ['no name', [item('Aglio'), item(' ')], 'invalid_item_name'],
    ['a long quantity', [item('Aglio', 'a'.repeat(31))], 'invalid_quantity'],
  ])('refuse %s, and add none', async (_, items, error) => {
    const { marta } = await setUp()
    await expectError(await toList(marta, await create(marta), items), 400, error)
    expect(await shopping(marta)).toEqual([])
  })
})

describe('another family', () => {
  it('cannot see, change, delete or shop for a recipe', async () => {
    const { marta, paolo } = await setUp()
    const id = await create(marta)
    const before = await read(marta, id)
    expect(await list(paolo)).toEqual([])
    await expectError(await paolo.call(`/recipes/${id}`), 404, 'recipe_not_found')
    await expectError(await put(paolo, id, { title: 'Altro' }), 404, 'recipe_not_found')
    await expectError(await remove(paolo, id), 404, 'recipe_not_found')
    await expectError(await toList(paolo, id, [item('Aglio')]), 404, 'recipe_not_found')
    expect(await read(marta, id)).toEqual(before)
    expect([await shopping(marta), await shopping(paolo)]).toEqual([[], []])
  })

  it('can use the same id for a recipe of its own', async () => {
    const { marta, paolo } = await setUp()
    const id = await create(marta)
    await create(paolo, { id, title: 'Polpette', ingredients: [{ name: 'Pane', qty: null }] })
    expect((await read(paolo, id)).ingredients).toEqual([{ name: 'Pane', qty: null }])
    expect((await read(marta, id)).title).toBe('Pasta alla Norma')
    await remove(paolo, id)
    expect(await list(marta)).toHaveLength(1)
  })

  it('does not get what was typed before this phone changed family', async () => {
    const { marta, paolo } = await setUp()
    const id = await create(marta)
    const headers = { 'X-Family-Id': paolo.familyId }
    const refused = [
      await marta.call('/recipes', { method: 'POST', body: norma(), headers }),
      await marta.call(`/recipes/${id}`, { method: 'PUT', body: norma(), headers }),
      await marta.call(`/recipes/${id}`, { method: 'DELETE', headers }),
      await marta.call(`/recipes/${id}/to-list`, { method: 'POST', body: { items: [item('Aglio')] }, headers }),
    ]
    for (const res of refused) await expectError(res, 409, 'other_family')
    expect(await list(marta)).toHaveLength(1)
    expect(await shopping(marta)).toEqual([])
    expect((await marta.call(`/recipes/${id}`, { method: 'DELETE', headers: { 'X-Family-Id': marta.familyId } })).status).toBe(204)
  })
})
