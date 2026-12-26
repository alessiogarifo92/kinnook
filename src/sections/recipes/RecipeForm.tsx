import { useId, useState, type SubmitEvent } from 'react'
import { Choice, Choices } from '../../app/Choices.tsx'
import { Field } from '../../app/Field.tsx'
import { Frame, PrimaryButton } from '../../app/Frame.tsx'
import { useAction } from '../../app/useAction.ts'
import { IngredientFields, newRow } from './IngredientFields.tsx'
import { MAX_STEPS, MAX_TITLE } from './limits.ts'
import type { RecipeInput } from './recipes.ts'

type RecipeFormProps = {
  title: string
  back: string
  initial: RecipeInput
  /** Why the form started again, until something else goes wrong. */
  warning?: string | null
  onSave: (input: RecipeInput) => Promise<void>
}

const SERVINGS = [2, 4, 6, 8]

/** Name, for how many people, ingredients, steps. The server checks the answers. */
export function RecipeForm({ title, back, initial, warning, onSave }: RecipeFormProps) {
  const { busy, error, run } = useAction()
  const [name, setName] = useState(initial.title)
  const [servings, setServings] = useState(initial.servings)
  /** What is written in the field for any other number of people, or null when the field is not there. */
  const [other, setOther] = useState(() =>
    initial.servings === null || SERVINGS.includes(initial.servings) ? null : String(initial.servings),
  )
  const [rows, setRows] = useState(() => {
    const saved = initial.ingredients.map(({ name, qty }) => newRow(name, qty ?? ''))
    return saved.length > 0 ? saved : [newRow()]
  })
  const [steps, setSteps] = useState(initial.steps)
  const stepsId = useId()

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    const written = other?.trim() ?? ''
    // Zero is a number that cannot be read: the server refuses it.
    const people = other === null ? servings : /^\d+$/.test(written) ? Number(written) : 0
    const ingredients = rows.map(({ name, qty }) => ({ name, qty })).filter(({ name, qty }) => name.trim() !== '' || qty.trim() !== '')
    void run(() => onSave({ title: name, servings: people, steps, ingredients }))
  }

  return (
    <Frame
      title={title}
      back={back}
      error={error ?? warning ?? null}
      primary={
        <PrimaryButton type="submit" form="recipe" busy={busy}>
          Salva ricetta
        </PrimaryButton>
      }
    >
      <form id="recipe" onSubmit={submit}>
        <Field label="Nome" value={name} maxLength={MAX_TITLE} onChange={(e) => setName(e.target.value)} />

        <Choices label="Per quante persone (facoltativo)">
          {SERVINGS.map((count) => (
            <Choice
              key={count}
              selected={other === null && servings === count}
              onSelect={() => {
                setServings(other === null && servings === count ? null : count)
                setOther(null)
              }}
            >
              {count}
            </Choice>
          ))}
          <Choice
            selected={other !== null}
            onSelect={() => {
              setServings(null)
              setOther(other === null ? '' : null)
            }}
          >
            Altro
          </Choice>
        </Choices>
        {other !== null && (
          <Field label="Quante persone" inputMode="numeric" maxLength={4} value={other} onChange={(e) => setOther(e.target.value)} />
        )}

        <IngredientFields rows={rows} onChange={setRows} />

        <div className="field">
          <label htmlFor={stepsId}>Come si fa (facoltativo)</label>
          <textarea id={stepsId} rows={6} value={steps} maxLength={MAX_STEPS} onChange={(e) => setSteps(e.target.value)} />
        </div>
      </form>
    </Frame>
  )
}
