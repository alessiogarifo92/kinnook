import { useState, type SubmitEvent } from 'react'
import { Choice, Choices } from '../../app/Choices.tsx'
import { Field } from '../../app/Field.tsx'
import { Frame, PrimaryButton } from '../../app/Frame.tsx'
import { MemberChip } from '../../app/Member.tsx'
import { useMe } from '../../app/session.tsx'
import { useAction } from '../../app/useAction.ts'
import { addDays, today } from '../../lib/dates.ts'
import { CATEGORIES, type CategoryId } from './categories.ts'
import { nameOf, type ExpenseInput } from './expenses.ts'
import { formatCents, isEqualSplit, parseCents, splitEqually, toField, type Share } from './money.ts'

type ExpenseFormProps = {
  title: string
  back: string
  /** Zero is an amount still to write. */
  initial: { title: string; amountCents: number; category: CategoryId; paidBy: string; date: string; shares: Share[] }
  /** Why the form started again, until something else goes wrong. */
  warning?: string | null
  onSave: (input: ExpenseInput) => Promise<void>
}

/** The avatar of somebody whose color is not known. */
const UNKNOWN_COLOR = '#222222'

const toFields = (shares: Share[]) => Object.fromEntries(shares.map(({ memberId, cents }) => [memberId, toField(cents)]))

/** How much, what, who paid, when, for whom. The server checks the answers. */
export function ExpenseForm({ title, back, initial, warning, onSave }: ExpenseFormProps) {
  const me = useMe()
  const { family, members } = me
  const { busy, error, run } = useAction()

  const wasIn = [...new Set([...initial.shares.map(({ memberId }) => memberId), initial.paidBy])]
  const people = [
    // Who was removed stays in the expenses they were already in.
    ...members.filter(({ id, removed }) => !removed || wasIn.includes(id)),
    // So does who joined after this phone last read the family: they are the last to arrive.
    ...wasIn.filter((id) => !members.some((member) => member.id === id)).map((id) => ({ id, name: nameOf(id, me), color: UNKNOWN_COLOR })),
  ]

  const [amount, setAmount] = useState(initial.amountCents === 0 ? '' : toField(initial.amountCents))
  const [name, setName] = useState(initial.title)
  const [category, setCategory] = useState(initial.category)
  const [paidBy, setPaidBy] = useState(initial.paidBy)
  const [date, setDate] = useState(initial.date)
  const [choosing, setChoosing] = useState(false)
  const [who, setWho] = useState(initial.shares.map(({ memberId }) => memberId))
  const [equal, setEqual] = useState(() => isEqualSplit(initial.amountCents, initial.shares, people.map(({ id }) => id)))
  /** What is written in the field of each member, when the shares are different. */
  const [parts, setParts] = useState<Record<string, string>>(() => toFields(initial.shares))

  const now = today(family.timezone)
  const presets = [
    { label: 'Oggi', value: now },
    { label: 'Ieri', value: addDays(now, -1) },
  ]
  const preset = choosing ? undefined : presets.find(({ value }) => value === date)

  const chosen = people.filter(({ id }) => who.includes(id))
  const toggle = (id: string) => setWho((ids) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]))

  const total = parseCents(amount)
  const equalShares = splitEqually(total ?? 0, chosen.map(({ id }) => id))
  const shares = equal
    ? equalShares
    : chosen.map(({ id }) => {
        const part = parts[id] ?? ''
        return { memberId: id, cents: part.trim() === '' ? 0 : parseCents(part) }
      })

  function splitDifferently() {
    // Starts from what was equal, to change only what is not.
    if (equal) setParts(total === null ? {} : toFields(equalShares))
    setEqual(false)
  }

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    void run(() => onSave({ title: name, amountCents: total, category, paidBy, date, shares }))
  }

  return (
    <Frame
      title={title}
      back={back}
      error={error ?? warning ?? null}
      primary={
        <PrimaryButton type="submit" form="expense" busy={busy}>
          Salva spesa
        </PrimaryButton>
      }
    >
      <form id="expense" onSubmit={submit}>
        <Field label="Quanto (€)" inputMode="decimal" placeholder="0,00" maxLength={14} value={amount} onChange={(e) => setAmount(e.target.value)} />
        <Field label="Che cosa" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />

        <Choices label="Categoria">
          {CATEGORIES.map(({ id, label }) => (
            <Choice key={id} selected={category === id} onSelect={() => setCategory(id)}>
              {label}
            </Choice>
          ))}
        </Choices>

        <Choices label="Chi ha pagato">
          {people.map((member) => (
            <MemberChip key={member.id} member={member} selected={paidBy === member.id} onToggle={() => setPaidBy(member.id)} />
          ))}
        </Choices>

        <Choices label="Quando">
          {presets.map(({ label, value }) => (
            <Choice
              key={label}
              selected={preset?.value === value}
              onSelect={() => {
                setDate(value)
                setChoosing(false)
              }}
            >
              {label}
            </Choice>
          ))}
          <Choice selected={!preset} onSelect={() => setChoosing(true)}>
            Scegli
          </Choice>
        </Choices>
        {!preset && <Field label="Giorno" type="date" value={date} onChange={(e) => setDate(e.target.value)} />}

        <Choices label="Per chi">
          {people.map((member) => (
            <MemberChip key={member.id} member={member} selected={who.includes(member.id)} onToggle={() => toggle(member.id)} />
          ))}
        </Choices>

        <Choices label="Come si divide">
          <Choice selected={equal} onSelect={() => setEqual(true)}>
            In parti uguali
          </Choice>
          <Choice selected={!equal} onSelect={splitDifferently}>
            In parti diverse
          </Choice>
        </Choices>
        {equal && total !== null && total > 0 && chosen.length > 0 && (
          <p className="hint">
            {total % chosen.length > 0 && 'Circa '}
            {formatCents(Math.floor(total / chosen.length))} a testa.
          </p>
        )}
        {!equal && (
          <>
            <div className="shares">
              {chosen.map(({ id, name }) => (
                <Field
                  key={id}
                  label={name}
                  inputMode="decimal"
                  placeholder="0,00"
                  maxLength={14}
                  value={parts[id] ?? ''}
                  onChange={(e) => setParts((all) => ({ ...all, [id]: e.target.value }))}
                />
              ))}
            </div>
            <p className="hint" role="status">
              {sharesNote(total, shares.map(({ cents }) => cents))}
            </p>
          </>
        )}
      </form>
    </Frame>
  )
}

/** How far the shares are from the total. */
function sharesNote(total: number | null, shares: (number | null)[]) {
  if (total === null || total === 0) return 'Scrivi prima quanto è costato.'
  if (shares.includes(null)) return 'Scrivi le parti in euro, per esempio 12,50.'
  const missing = total - shares.reduce<number>((sum, cents) => sum + (cents ?? 0), 0)
  if (missing === 0) return 'Le parti fanno il totale.'
  return missing > 0 ? `Mancano ${formatCents(missing)}.` : `Le parti superano il totale di ${formatCents(-missing)}.`
}
