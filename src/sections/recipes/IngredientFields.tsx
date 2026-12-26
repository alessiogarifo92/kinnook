import { useId, type KeyboardEvent } from 'react'
import { SecondaryButton } from '../../app/Frame.tsx'
import { TrashIcon } from '../../app/icons.tsx'
import { MAX_NAME, MAX_QTY } from '../shopping/limits.ts'
import { MAX_INGREDIENTS } from './limits.ts'

/** What is written for one ingredient. */
type Row = { key: string; name: string; qty: string; added: boolean }

export const newRow = (name = '', qty = ''): Row => ({ key: crypto.randomUUID(), name, qty, added: false })

/** One row for each ingredient. Rows left empty do not matter. */
export function IngredientFields({ rows, onChange }: { rows: Row[]; onChange: (rows: Row[]) => void }) {
  const id = useId()
  const isFull = rows.length >= MAX_INGREDIENTS

  const change = (key: string, written: Partial<Row>) => onChange(rows.map((row) => (row.key === key ? { ...row, ...written } : row)))
  /** Adds an empty row, which takes the focus, so that the keyboard stays open. */
  const addAt = (index: number) => onChange(rows.toSpliced(index, 0, { ...newRow(), added: true }))

  /** Enter goes on writing ingredients instead of saving a recipe written halfway. */
  function onEnter(e: KeyboardEvent, next: () => void) {
    if (e.key !== 'Enter') return
    e.preventDefault()
    next()
  }

  return (
    <div className="ingredient-fields" role="group" aria-labelledby={id}>
      <p id={id}>Ingredienti</p>
      <ul>
        {rows.map(({ key, name, qty, added }, i) => (
          <li key={key} className="field">
            <input
              type="text"
              autoComplete="off"
              enterKeyHint="next"
              aria-label={`Ingrediente ${i + 1}`}
              placeholder="Che cosa"
              maxLength={MAX_NAME}
              autoFocus={added}
              value={name}
              onChange={(e) => change(key, { name: e.target.value })}
              onKeyDown={(e) => onEnter(e, () => (e.currentTarget.nextElementSibling as HTMLElement).focus())}
            />
            <input
              type="text"
              autoComplete="off"
              enterKeyHint="next"
              aria-label={`Quantità ${i + 1}`}
              placeholder="Quanto"
              maxLength={MAX_QTY}
              value={qty}
              onChange={(e) => change(key, { qty: e.target.value })}
              onKeyDown={(e) => onEnter(e, () => !isFull && addAt(i + 1))}
            />
            <button type="button" aria-label={`Togli ingrediente ${i + 1}`} onClick={() => onChange(rows.filter((row) => row.key !== key))}>
              <TrashIcon />
            </button>
          </li>
        ))}
      </ul>
      {!isFull && <SecondaryButton onClick={() => addAt(rows.length)}>Aggiungi ingrediente</SecondaryButton>}
    </div>
  )
}
