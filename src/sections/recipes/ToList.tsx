import { useState } from 'react'
import { Choice, Choices } from '../../app/Choices.tsx'
import { Frame, PrimaryButton, SecondaryButton } from '../../app/Frame.tsx'
import { navigate } from '../../app/router.tsx'
import { useMe } from '../../app/session.tsx'
import { useAction } from '../../app/useAction.ts'
import { api, ApiError, TIMEOUT_MS } from '../../lib/api.ts'
import { holdUpdate, releaseUpdate } from '../../lib/update.ts'
import { ingredientsText, recipePath, type Recipe } from './recipes.ts'

type Selection = { items: { id: string; name: string; qty: string | null }[]; leftOut: string[] }

/**
 * What was sent and has no answer yet, by family and recipe, with the time of the first try. It may be in the list already,
 * so the next try must have the same ids: they stay here also when the page is left, until an answer arrives.
 */
const unanswered = new Map<string, Selection & { since: number }>()

// They are only in memory: until the answer the app must not load again to start a new version.
function remember(key: string, tried: Selection & { since: number }) {
  unanswered.set(key, tried)
  holdUpdate(`to-list ${key}`)
}

function forget(key: string) {
  unanswered.delete(key)
  releaseUpdate(`to-list ${key}`)
}

/**
 * After this long from the first try the ingredients may have been in the list and bought: sending the same ids again would
 * add nothing and say that it did. So the member chooses again, and the ids are new.
 */
const RETRY_MS = 2 * 60_000

const isOld = ({ since }: { since: number }) => Date.now() - since > RETRY_MS

const wholeRecipe = ({ ingredients }: Recipe): Selection => ({
  items: ingredients.map(({ name, qty }) => ({ id: crypto.randomUUID(), name, qty })),
  leftOut: [],
})

/** An answer that says no: nothing was added. */
const isRefusal = (error: unknown) => error instanceof ApiError && error.status >= 400 && error.status < 500

/** Adds the ingredients of a recipe to the shopping list: all of them, unless some are left out. */
export function ToList({ recipe }: { recipe: Recipe }) {
  const { family } = useMe()
  const { busy, error, run } = useAction()
  const key = `${family.id} ${recipe.id}`
  const [before] = useState(() => unanswered.get(key))
  // One id for every try, so that ingredients whose answer was lost are not added twice.
  const [{ items, leftOut }, setSelection] = useState<Selection>(() => (before && !isOld(before) ? before : wholeRecipe(recipe)))
  /** Whether they may be in the list already. `now`: the choice cannot change until an answer arrives. `before`: it starts over. */
  const [uncertain, setUncertain] = useState<'now' | 'before' | null>(before ? (isOld(before) ? 'before' : 'now') : null)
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
  const leaveOut = (ids: string[]) => setSelection({ items, leftOut: ids })
  const toggle = (id: string) => leaveOut(leftOut.includes(id) ? leftOut.filter((other) => other !== id) : [...leftOut, id])
  const add = () =>
    void run(async () => {
      const earlier = uncertain === 'now' ? unanswered.get(key) : undefined
      if (earlier && isOld(earlier)) {
        setSelection(wholeRecipe(recipe))
        setUncertain('before')
        return
      }
      remember(key, { items, leftOut, since: earlier?.since ?? Date.now() })
      try {
        const signal = AbortSignal.timeout(TIMEOUT_MS)
        await api(`/recipes/${recipe.id}/to-list`, { method: 'POST', body: { items: chosen }, family: family.id, signal })
      } catch (e) {
        // A refusal says nothing about the tries before it.
        if (isRefusal(e) && uncertain !== 'now') forget(key)
        else setUncertain('now')
        throw e
      }
      forget(key)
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
      {uncertain === 'now' ? (
        <p>Forse sono già nella spesa: la risposta non è arrivata. Riprova: quello che c’è già non si aggiunge due volte.</p>
      ) : (
        <>
          <p>
            {uncertain === 'before'
              ? 'L’ultima volta la risposta non è arrivata. Guarda nella spesa che cosa c’è già, poi togli qui la spunta a quello che non serve.'
              : 'Togli la spunta a quello che hai già in casa.'}
          </p>
          <Choices label="Ingredienti">
            <Choice selected={chosen.length === items.length} onSelect={() => leaveOut([])}>
              Tutti
            </Choice>
            <Choice selected={chosen.length === 0} onSelect={() => leaveOut(items.map(({ id }) => id))}>
              Nessuno
            </Choice>
          </Choices>
        </>
      )}
      <ul className="rows recipe-rows">
        {items.map(({ id, name, qty }) => (
          <li key={id}>
            <label className="check">
              <input type="checkbox" checked={!leftOut.includes(id)} disabled={busy || uncertain === 'now'} onChange={() => toggle(id)} />
              <span className="row-label">{name}</span>
              {qty && <small>{qty}</small>}
            </label>
          </li>
        ))}
      </ul>
    </Frame>
  )
}
