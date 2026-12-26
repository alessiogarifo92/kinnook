import { Hono, type Context } from 'hono'
import { MAX_INGREDIENTS, MAX_SERVINGS, MAX_STEPS, MAX_TITLE } from '../../src/sections/recipes/limits.ts'
import { MAX_NAME, MAX_QTY } from '../../src/sections/shopping/limits.ts'
import type { SessionEnv } from '../env.ts'
import { addItems, readItem, readText } from '../items.ts'
import { apiError } from '../lib/errors.ts'
import { readBody } from '../lib/input.ts'
import { isId } from '../lib/money-input.ts'
import { readBasis } from '../lib/version.ts'
import { deleteRecipe, listRecipes, loadRecipe, saveRecipe, type RecipeInput } from '../recipes.ts'
import { requireSameFamily } from '../session.ts'

export const recipes = new Hono<SessionEnv>()

// What was typed for a family must not end up in one joined later.
recipes.use(requireSameFamily)

const author = (c: Context<SessionEnv>) => ({ familyId: c.get('familyId'), memberId: c.get('memberId') })

/** The fields of a recipe, checked. */
function readRecipe(body: Record<string, unknown>): RecipeInput {
  const title = readText(body.title, MAX_TITLE, 'invalid_recipe_title')
  if (title === '') throw apiError(400, 'invalid_recipe_title')
  const servings = body.servings ?? null
  const isCount = Number.isInteger(servings) && (servings as number) >= 1 && (servings as number) <= MAX_SERVINGS
  if (servings !== null && !isCount) throw apiError(400, 'invalid_servings')
  return { title, servings: servings as number | null, steps: readSteps(body.steps), ingredients: readIngredients(body.ingredients) }
}

/** Unlike `readText`, it keeps the lines. */
function readSteps(value: unknown) {
  if (typeof value !== 'string') throw apiError(400, 'invalid_steps')
  const steps = value.replace(/\r\n?/g, '\n').trim()
  if (steps.length > MAX_STEPS) throw apiError(400, 'invalid_steps')
  return steps
}

/** The limits are those of an item, so that every ingredient can go to the shopping list. */
function readIngredients(value: unknown) {
  if (!Array.isArray(value)) throw apiError(400, 'invalid_recipe')
  if (value.length > MAX_INGREDIENTS) throw apiError(400, 'too_many_ingredients')
  return value.map((ingredient: { name?: unknown; qty?: unknown } | null) => {
    const name = readText(ingredient?.name, MAX_NAME, 'invalid_ingredient')
    if (name === '') throw apiError(400, 'invalid_ingredient')
    return { name, qty: readText(ingredient?.qty, MAX_QTY, 'invalid_quantity') || null }
  })
}

recipes.get('/', async (c) => c.json(await listRecipes(c.env.DB, c.get('familyId'))))

recipes.get('/:id', async (c) => c.json(await loadRecipe(c.env.DB, c.get('familyId'), c.req.param('id'))))

// The phone makes the id, so that sending the same recipe again does not add another one.
recipes.post('/', async (c) => {
  const body = await readBody(c)
  if (!isId(body.id)) throw apiError(400, 'invalid_recipe')
  await saveRecipe(c.env.DB, author(c), body.id, readRecipe(body))
  return c.body(null, 204)
})

recipes.put('/:id', async (c) => {
  const body = await readBody(c)
  const input = readRecipe(body)
  const basis = readBasis(body)
  const { id } = await loadRecipe(c.env.DB, c.get('familyId'), c.req.param('id'))
  await saveRecipe(c.env.DB, author(c), id, input, basis)
  return c.body(null, 204)
})

recipes.delete('/:id', async (c) => {
  await deleteRecipe(c.env.DB, c.get('familyId'), c.req.param('id'))
  return c.body(null, 204)
})

// The phone sends the ingredients it shows, not their positions: somebody may have changed the recipe in the meantime.
// It makes their ids too, so that sending them again adds nothing.
recipes.post('/:id/to-list', async (c) => {
  const { items } = await readBody(c)
  if (!Array.isArray(items) || items.length === 0) throw apiError(400, 'no_ingredients')
  if (items.length > MAX_INGREDIENTS) throw apiError(400, 'too_many_ingredients')
  const chosen = items.map((item: Record<string, unknown> | null) => readItem(item ?? {}))
  await loadRecipe(c.env.DB, c.get('familyId'), c.req.param('id'))
  await addItems(c.env.DB, author(c), chosen)
  return c.body(null, 204)
})
