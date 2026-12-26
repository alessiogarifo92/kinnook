import { useRef, useState, type SubmitEvent } from 'react'
import { Field } from '../../app/Field.tsx'
import { Frame, PrimaryButton } from '../../app/Frame.tsx'
import { ApiError } from '../../lib/api.ts'
import { errorMessage } from '../../lib/messages.ts'
import { AISLES, type AisleId } from './aisles.ts'
import { MAX_NAME, MAX_QTY } from './limits.ts'
import { problemMessage } from './problem.ts'
import { useShoppingList } from './ShoppingProvider.tsx'

const missingName = errorMessage(new ApiError(400, 'invalid_item_name'))

/** Stays open after each item, because a list is written many items at a time. */
export function AddItem() {
  const { problem, refused, store } = useShoppingList()
  const [aisle, setAisle] = useState<AisleId | null>(null)
  const [added, setAdded] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const form = useRef<HTMLFormElement>(null)

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const read = (field: string) => String(data.get(field)).trim().replace(/\s+/g, ' ')
    const name = read('name')
    if (name) {
      store.add({ name, qty: read('qty') || null, aisle })
      e.currentTarget.reset()
      setAisle(null)
    }
    setAdded(name || null)
    setError(name ? null : missingName)
    // Keeps the keyboard open for the next one.
    form.current!.querySelector('input')!.focus()
  }

  return (
    <Frame
      title="Nuovo prodotto"
      back="/spesa"
      error={error ?? problemMessage(problem, refused)}
      primary={
        <>
          {added && !refused && (
            <div className="list-note">
              <p role="status">{added} è in lista.</p>
            </div>
          )}
          <PrimaryButton type="submit" form="add-item">
            Aggiungi alla lista
          </PrimaryButton>
        </>
      }
    >
      <form id="add-item" ref={form} onSubmit={submit}>
        <Field label="Prodotto" name="name" maxLength={MAX_NAME} />
        <Field label="Quantità (facoltativa)" name="qty" maxLength={MAX_QTY} />
        <fieldset className="field aisles">
          <legend>Reparto (facoltativo)</legend>
          <div className="chips">
            {AISLES.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                className="chip"
                aria-pressed={aisle === id}
                onClick={() => setAisle(aisle === id ? null : id)}
              >
                {label}
              </button>
            ))}
          </div>
        </fieldset>
      </form>
    </Frame>
  )
}
