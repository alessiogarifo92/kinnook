import { NotFound } from '../../app/NotFound.tsx'
import { ExpensePage } from './ExpensePage.tsx'
import { FamilyBalances } from './FamilyBalances.tsx'
import { NewExpense } from './NewExpense.tsx'
import { Overview } from './Overview.tsx'
import { SettleUp } from './SettleUp.tsx'
import './expenses.css'

/**
 * Pages under /conti: what the member owes and the latest expenses, `/nuova`, `/saldi` for everybody's balance,
 * `/salda/<from>/<to>` to record a payment, and `/spesa/<id>` with its own sub-pages.
 */
export function Expenses({ segments }: { segments: string[] }) {
  const [first, second, third, ...rest] = segments

  if (first === undefined) return <Overview />
  if (first === 'nuova' && second === undefined) return <NewExpense />
  if (first === 'saldi' && second === undefined) return <FamilyBalances />
  if (first === 'salda' && second !== undefined && third !== undefined && rest.length === 0) {
    return <SettleUp key={`${second} ${third}`} from={second} to={third} />
  }
  if (first === 'spesa' && second !== undefined && rest.length === 0) {
    // The form has its own key, so that the expense is read again when it opens.
    return <ExpensePage key={`${second} ${third === 'modifica'}`} id={second} page={third} />
  }
  return <NotFound />
}
