import { useState } from 'react'
import { Frame, PrimaryButton, SecondaryButton } from '../../app/Frame.tsx'
import { Link, navigate } from '../../app/router.tsx'
import { useMe } from '../../app/session.tsx'
import { today } from '../../lib/dates.ts'
import { errorMessage } from '../../lib/messages.ts'
import {
  dayText, debtText, expensePath, nameOf, settlementLabel, settlePath, transfersOf, useBalances, useExpenses, type Balances,
  type Expense,
} from './expenses.ts'
import { formatCents } from './money.ts'

/** What the member owes or is owed, then expenses and payments from the latest. */
export function Overview() {
  const balances = useBalances()
  const latest = useExpenses()
  const error = balances.error ?? latest.error

  function content() {
    if (error !== undefined) {
      return (
        <>
          <p role="alert">{errorMessage(error)}</p>
          <div className="actions">
            <SecondaryButton
              onClick={() => {
                balances.reload()
                latest.reload()
              }}
            >
              Riprova
            </SecondaryButton>
          </div>
        </>
      )
    }
    if (!balances.data || !latest.data) return <p role="status">Un momento…</p>
    const { expenses, next } = latest.data
    if (expenses.length === 0) {
      return (
        <>
          <h2>Nessuna spesa</h2>
          <p>Aggiungi la prima: qui vedrai subito chi deve soldi a chi.</p>
        </>
      )
    }
    return (
      <>
        <OwnDebts balances={balances.data} />
        <Rows expenses={expenses} />
        {next && <Older before={next} />}
      </>
    )
  }

  return (
    <Frame title="Conti" primary={<PrimaryButton onClick={() => navigate('/conti/nuova')}>Aggiungi spesa</PrimaryButton>}>
      {content()}
    </Frame>
  )
}

function OwnDebts({ balances: { balances, transfers } }: { balances: Balances }) {
  const me = useMe()
  const own = transfersOf(me.member.id, transfers)
  return (
    <>
      {own.length === 0 && <h2>Sei in pari</h2>}
      {own.map((transfer) => {
        const text = debtText(transfer, me)
        return (
          <section key={transfer.from + transfer.to} className="debt">
            <h2>{text}</h2>
            <button
              type="button"
              className="chip choice"
              aria-label={`Segna come saldato: ${text}`}
              onClick={() => navigate(settlePath(transfer))}
            >
              Segna come saldato
            </button>
          </section>
        )
      })}
      {balances.length > 2 && (
        <button type="button" className="chip choice" onClick={() => navigate('/conti/saldi')}>
          Saldi di tutti
        </button>
      )}
    </>
  )
}

function Rows({ expenses }: { expenses: Expense[] }) {
  const me = useMe()
  const now = today(me.family.timezone)
  return (
    <ul className="rows expenses">
      {expenses.map((expense) => {
        const day = dayText(expense.date, now)
        const isSettlement = expense.kind === 'settlement'
        return (
          <li key={expense.id}>
            <Link className="row" href={expensePath(expense.id)}>
              <span className="row-label">
                {isSettlement ? settlementLabel(expense, me) : expense.title}
                <small>{isSettlement ? day.charAt(0).toUpperCase() + day.slice(1) : `Pagato da ${nameOf(expense.paidBy, me)}, ${day}`}</small>
              </span>
              <b>{formatCents(expense.amountCents)}</b>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

/** The expenses after `before`, thirty at a time, read only when asked for. */
function Older({ before }: { before: string }) {
  const [open, setOpen] = useState(false)
  if (open) return <OlderRows before={before} />
  return (
    <div className="actions">
      <SecondaryButton onClick={() => setOpen(true)}>Mostra le precedenti</SecondaryButton>
    </div>
  )
}

function OlderRows({ before }: { before: string }) {
  const { data, error, reload } = useExpenses(before)
  if (error !== undefined) {
    return (
      <>
        <p role="alert">{errorMessage(error)}</p>
        <div className="actions">
          <SecondaryButton onClick={reload}>Riprova</SecondaryButton>
        </div>
      </>
    )
  }
  if (!data) return <p role="status">Un momento…</p>
  return (
    <>
      <Rows expenses={data.expenses} />
      {data.next && <Older before={data.next} />}
    </>
  )
}
