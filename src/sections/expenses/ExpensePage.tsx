import { Frame, PrimaryButton, SecondaryButton } from '../../app/Frame.tsx'
import { MemberAvatar } from '../../app/Member.tsx'
import { NotFound } from '../../app/NotFound.tsx'
import { navigate } from '../../app/router.tsx'
import { useMe } from '../../app/session.tsx'
import { useAction } from '../../app/useAction.ts'
import { useApi } from '../../app/useApi.ts'
import { useChange } from '../../app/useChange.ts'
import { apiDelete } from '../../lib/api.ts'
import { longDate, today } from '../../lib/dates.ts'
import { CATEGORIES } from './categories.ts'
import { ExpenseForm } from './ExpenseForm.tsx'
import { dayText, expensePath, nameOf, paymentText, type Expense } from './expenses.ts'
import { formatCents } from './money.ts'
import { Waiting } from './Waiting.tsx'

/** An expense or a settlement. Sub-pages: `/modifica`, for expenses only, and `/elimina`. */
export function ExpensePage({ id, page }: { id: string; page: string | undefined }) {
  const { family } = useMe()
  const { data: expense, error, reload } = useApi<Expense>(`/expenses/${id}`, { family: family.id })
  if (!expense) return <Waiting title="Spesa" back="/conti" error={error} reload={reload} />

  const isExpense = expense.kind === 'expense'
  if (page === undefined) return isExpense ? <Details expense={expense} /> : <Payment expense={expense} />
  if (page === 'modifica' && isExpense) return <Change expense={expense} />
  if (page === 'elimina') return <Delete expense={expense} />
  return <NotFound />
}

type Props = { expense: Expense }

function Details({ expense }: Props) {
  const me = useMe()
  const path = expensePath(expense.id)
  return (
    <Frame title="Spesa" back="/conti" primary={<PrimaryButton onClick={() => navigate(`${path}/modifica`)}>Modifica</PrimaryButton>}>
      <h2>{expense.title}</h2>
      <p className="total">{formatCents(expense.amountCents)}</p>
      <p className="payer">
        Pagato da {nameOf(expense.paidBy, me)}, {dayText(expense.date, today(me.family.timezone))}
      </p>
      <p>{CATEGORIES.find(({ id }) => id === expense.category)?.label}</p>
      <h2>Diviso così</h2>
      <ul className="rows expenses">
        {expense.shares.map(({ memberId, cents }) => {
          const member = me.members.find(({ id }) => id === memberId)
          return (
            <li key={memberId} className="row">
              {member && <MemberAvatar member={member} />}
              <span className="row-label">{nameOf(memberId, me)}</span>
              <b>{formatCents(cents)}</b>
            </li>
          )
        })}
      </ul>
      <div className="actions">
        <SecondaryButton onClick={() => navigate(`${path}/elimina`)}>Elimina</SecondaryButton>
      </div>
    </Frame>
  )
}

function Payment({ expense }: Props) {
  const me = useMe()
  const transfer = { from: expense.paidBy, to: expense.shares[0]!.memberId, cents: expense.amountCents }
  return (
    <Frame
      title="Pagamento"
      back="/conti"
      primary={<PrimaryButton onClick={() => navigate(`${expensePath(expense.id)}/elimina`)}>Annulla pagamento</PrimaryButton>}
    >
      <h2>{paymentText(transfer, me)}</h2>
      <p>
        {longDate(expense.date)} {expense.date.slice(0, 4)}
      </p>
    </Frame>
  )
}

function Change({ expense: opened }: Props) {
  const { current: expense, warning, save } = useChange(opened, `/expenses/${opened.id}`)
  return (
    <ExpenseForm
      key={expense.version}
      warning={warning}
      title="Modifica spesa"
      back={expensePath(expense.id)}
      initial={{ ...expense, category: expense.category ?? 'other' }}
      onSave={async (body) => {
        await save(body)
        navigate('/conti', { replace: true })
      }}
    />
  )
}

function Delete({ expense }: Props) {
  const { family } = useMe()
  const { busy, error, run } = useAction()
  const isExpense = expense.kind === 'expense'
  const remove = () =>
    void run(async () => {
      await apiDelete(`/expenses/${expense.id}`, family.id)
      navigate('/conti', { replace: true })
    })

  return (
    <Frame
      title={isExpense ? 'Elimina spesa' : 'Pagamento'}
      back={expensePath(expense.id)}
      error={error}
      primary={
        <PrimaryButton busy={busy} onClick={remove}>
          {isExpense ? 'Sì, elimina' : 'Sì, annulla'}
        </PrimaryButton>
      }
    >
      <h2>{isExpense ? `Eliminare “${expense.title}”?` : 'Annullare questo pagamento?'}</h2>
      <p>{isExpense ? 'Sparisce dai conti di tutta la famiglia, e i saldi cambiano.' : 'Il debito torna nei conti di tutta la famiglia.'}</p>
    </Frame>
  )
}
