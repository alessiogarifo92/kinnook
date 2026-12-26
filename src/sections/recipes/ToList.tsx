import { useState } from 'react'
import { Choice, Choices } from '../../app/Choices.tsx'
import { Frame, PrimaryButton, SecondaryButton } from '../../app/Frame.tsx'
import { navigate } from '../../app/router.tsx'
import { useMe } from '../../app/session.tsx'
import { useAction } from '../../app/useAction.ts'
import { api } from '../../lib/api.ts'
import { ingredientsText, recipePath, type Recipe } from './recipes.ts'

/** Adds the ingredients of a recipe to the shopping list: all of them, unless some are left out. */
export function ToList({ recipe }: { recipe: Recipe }) {
  const { family } = useMe()
  const { busy, error, run } = useAction()
  // One id for every try, so that ingredients whose answer was lost are not added twice.
  const [items] = useState(() => recipe.ingredients.map(({ name, qty }) => ({ id: crypto.randomUUID(), name, qty })))
  const [leftOut, setLeftOut] = useState<string[]>([])
  /** How many went to the list, once they did. */
  const [added, setAdded] = useState<number | null>(null)

  const back = recipePath(recipe.id)
  if (added !== null) {
    return (
      <Frame title="Alla spesa" back={back} primary={<PrimaryButton onClick={() => navigate('/spesa', { replace: true })}>Vai alla spesa</PrimaryButton>}>
        <h2 role="status">
          {ingredientsText(added)} {added === 1 ? 'aggiunto' : 'aggiunti'} alla spesa
        </h2>
        <p>Da adesso li vede tutta la famiglia.</p>
        <div className="actions">
          <SecondaryButton onClick={() => navigate(back, { replace: true })}>Torna alla ricetta</SecondaryButton>
        </div>
      </Frame>
    )
  }

  const chosen = items.filter(({ id }) => !leftOut.includes(id))
  const toggle = (id: string) => setLeftOut((ids) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]))
  const add = () =>
    void run(async () => {
      await api(`/recipes/${recipe.id}/to-list`, { method: 'POST', body: { items: chosen }, family: family.id })
      setAdded(chosen.length)
    })

  return (
    <Frame
      title="Alla spesa"
      back={back}
      error={error}
      primary={
        <PrimaryButton busy={busy} onClick={add}>
          {chosen.length > 0 ? `Aggiungi ${ingredientsText(chosen.length)}` : 'Aggiungi alla spesa'}
        </PrimaryButton>
      }
    >
      <h2>Che cosa manca?</h2>
      <p>Togli la spunta a quello che hai già in casa.</p>
      <Choices label="Ingredienti">
        <Choice selected={chosen.length === items.length} onSelect={() => setLeftOut([])}>
          Tutti
        </Choice>
        <Choice selected={chosen.length === 0} onSelect={() => setLeftOut(items.map(({ id }) => id))}>
          Nessuno
        </Choice>
      </Choices>
      <ul className="rows recipe-rows">
        {items.map(({ id, name, qty }) => (
          <li key={id}>
            <label className="check">
              <input type="checkbox" checked={!leftOut.includes(id)} onChange={() => toggle(id)} />
              <span className="row-label">{name}</span>
              {qty && <small>{qty}</small>}
            </label>
          </li>
        ))}
      </ul>
    </Frame>
  )
}
