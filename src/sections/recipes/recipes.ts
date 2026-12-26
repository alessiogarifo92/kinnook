import { useApi } from '../../app/useApi.ts'

/** One row of `GET /recipes`. */
export type RecipeSummary = {
  id: string
  title: string
  /** Null when nobody said for how many people it is. */
  servings: number | null
}

export type Recipe = RecipeSummary & {
  /** Grows at every change (src/app/useChange.ts). */
  version: number
  /** Lines of text, or empty. */
  steps: string
  ingredients: { name: string; qty: string | null }[]
}

/** What `POST` and, with a version, `PUT` on `/recipes` take. */
export type RecipeInput = Omit<Recipe, 'id' | 'version'>

const REFRESH_MS = 60_000

/** The recipes of the family, in order of arrival, kept up to date while the app is visible. */
export const useRecipes = () => useApi<RecipeSummary[]>('/recipes', { everyMs: REFRESH_MS })

export const recipePath = (id: string) => `/ricette/${id}`

/** "1 persona", "4 persone" */
export const servingsText = (servings: number) => `${servings} ${servings === 1 ? 'persona' : 'persone'}`

/** "1 ingrediente", "4 ingredienti" */
export const ingredientsText = (count: number) => `${count} ${count === 1 ? 'ingrediente' : 'ingredienti'}`
