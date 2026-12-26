import { apiError } from './lib/errors.ts'

/** What a member writes. */
export type RecipeInput = {
  title: string
  servings: number | null
  /** Lines of text, or empty. */
  steps: string
  ingredients: { name: string; qty: string | null }[]
}

/** What `GET /recipes` answers; the client type is `RecipeSummary` in src/sections/recipes/recipes.ts. */
export async function listRecipes(db: D1Database, familyId: string) {
  const { results } = await db
    .prepare('SELECT id, title, servings FROM recipes WHERE family_id = ? AND deleted_at IS NULL ORDER BY rowid')
    .bind(familyId)
    .all<{ id: string; title: string; servings: number | null }>()
  return results
}

/** The client type is `Recipe` in src/sections/recipes/recipes.ts. */
export async function loadRecipe(db: D1Database, familyId: string, id: string) {
  const row = await db
    .prepare(
      `SELECT r.id, r.title, r.servings, r.steps,
         (SELECT json_group_array(json_object('name', i.name, 'qty', i.qty) ORDER BY i.position)
          FROM ingredients i WHERE i.family_id = r.family_id AND i.recipe_id = r.id) AS ingredients
       FROM recipes r WHERE r.family_id = ? AND r.id = ? AND r.deleted_at IS NULL`,
    )
    .bind(familyId, id)
    .first<Omit<RecipeInput, 'ingredients'> & { id: string; ingredients: string }>()
  if (!row) throw apiError(404, 'recipe_not_found')
  return { ...row, ingredients: JSON.parse(row.ingredients) as RecipeInput['ingredients'] }
}

/** SQL: the recipe ?2 of the family ?1, if it has not been deleted. */
const SAVED = 'SELECT id FROM recipes WHERE family_id = ?1 AND id = ?2 AND deleted_at IS NULL'

/**
 * Saves a recipe with its ingredients, whether its id is new or not: a double tap saves the same one twice. A deleted
 * one stays deleted. Three queries, whatever the number of ingredients.
 */
export async function saveRecipe(
  db: D1Database,
  { familyId, memberId }: { familyId: string; memberId: string },
  id: string,
  { title, servings, steps, ingredients }: RecipeInput,
) {
  const [saved] = await db.batch([
    db
      .prepare(
        `INSERT INTO recipes (family_id, id, title, servings, steps, created_by) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (family_id, id) DO UPDATE SET title = excluded.title, servings = excluded.servings, steps = excluded.steps
         WHERE deleted_at IS NULL`,
      )
      .bind(familyId, id, title, servings, steps, memberId),
    // Both only if the recipe has been saved.
    db
      .prepare(`DELETE FROM ingredients WHERE family_id = ?1 AND recipe_id = (${SAVED})`)
      .bind(familyId, id),
    db
      .prepare(
        `INSERT INTO ingredients (family_id, recipe_id, position, name, qty)
         SELECT ?1, ?2, key, value ->> 'name', value ->> 'qty' FROM json_each(?3) WHERE EXISTS (${SAVED})`,
      )
      .bind(familyId, id, JSON.stringify(ingredients)),
  ])
  if (saved!.meta.changes === 0) throw apiError(404, 'recipe_not_found')
}

/** The row stays, so that its id is not used again. */
export async function deleteRecipe(db: D1Database, familyId: string, id: string) {
  const { meta } = await db
    .prepare('UPDATE recipes SET deleted_at = ? WHERE family_id = ? AND id = ? AND deleted_at IS NULL')
    .bind(new Date().toISOString(), familyId, id)
    .run()
  if (meta.changes === 0) throw apiError(404, 'recipe_not_found')
}
