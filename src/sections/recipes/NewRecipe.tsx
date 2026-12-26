import { useState } from 'react'
import { navigate } from '../../app/router.tsx'
import { useMe } from '../../app/session.tsx'
import { api, TIMEOUT_MS } from '../../lib/api.ts'
import { RecipeForm } from './RecipeForm.tsx'

export function NewRecipe() {
  const { family } = useMe()
  // One id for every try, so that a recipe whose answer was lost is not added twice.
  const [id] = useState(() => crypto.randomUUID())
  return (
    <RecipeForm
      title="Nuova ricetta"
      back="/ricette"
      initial={{ title: '', servings: null, steps: '', ingredients: [] }}
      onSave={async (input) => {
        const signal = AbortSignal.timeout(TIMEOUT_MS)
        await api('/recipes', { method: 'POST', body: { id, ...input }, family: family.id, signal })
        navigate('/ricette', { replace: true })
      }}
    />
  )
}
