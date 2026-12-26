import { useMe } from '../../app/session.tsx'
import { useApi } from '../../app/useApi.ts'
import { addDays, fullDate } from '../../lib/dates.ts'
import { UNKNOWN, type Me } from '../../lib/me.ts'
import type { CategoryId } from './categories.ts'
import { formatCents, type Share } from './money.ts'

/** An expense as `GET /expenses` lists it, or a settlement: one share, of who received the money. */
export type Expense = {
  id: string
  /** Grows at every change (src/app/useChange.ts). */
  version: number
  kind: 'expense' | 'settlement'
  /** Empty for a settlement, and `category` is null. */
  title: string
  amountCents: number
  category: CategoryId | null
  paidBy: string
  date: string
  /** In family order. */
  shares: Share[]
}

/** What `POST` and, with a version, `PUT` on `/expenses` take. Null is an amount that cannot be read: the server refuses it. */
export type ExpenseInput = {
  title: string
  amountCents: number | null
  category: CategoryId
  paidBy: string
  date: string
  shares: { memberId: string; cents: number | null }[]
}

export type Transfer = { from: string; to: string; cents: number }

/** Answer of `GET /balances`. */
export type Balances = {
  /** Positive: the family owes them. Negative: they owe. Removed members are here until they reach zero. */
  balances: { memberId: string; cents: number }[]
  /** The payments that would settle everything. */
  transfers: Transfer[]
}

// Not every minute: each answer of `GET /balances` goes through all the expenses of the family. The list is read at the same
// moments, so that it never shows an expense that the balances above it do not have.
const useFamilyApi = <T>(path: string) => useApi<T>(path, { whenBack: true, family: useMe().family.id })

/** The balances of the family, read when a screen opens and when the app comes back to it. */
export const useBalances = () => useFamilyApi<Balances>('/balances')

/** Thirty expenses from the latest, or those that come after `before`; `next` is the `before` of the older ones. */
export const useExpenses = (before?: string) =>
  useFamilyApi<{ expenses: Expense[]; next: string | null }>(before ? `/expenses?before=${before}` : '/expenses')

/** The payments a member has to make or to receive. */
export const transfersOf = (memberId: string, transfers: Transfer[]) =>
  transfers.filter(({ from, to }) => from === memberId || to === memberId)

/** Somebody who has just joined may be in an expense before this phone knows them. */
export const nameOf = (id: string, { members }: Me) => members.find((member) => member.id === id)?.name ?? UNKNOWN.name

/** "a Luca", "ad Anna" */
const toName = (name: string) => `${/^[aà]/i.test(name) ? 'ad' : 'a'} ${name}`

/** "Devi € 24,50 a Luca", "Luca ti deve € 24,50", "Luca deve € 24,50 ad Anna" */
export function debtText({ from, to, cents }: Transfer, me: Me) {
  const amount = formatCents(cents)
  if (from === me.member.id) return `Devi ${amount} ${toName(nameOf(to, me))}`
  if (to === me.member.id) return `${nameOf(from, me)} ti deve ${amount}`
  return `${nameOf(from, me)} deve ${amount} ${toName(nameOf(to, me))}`
}

/** "Hai dato € 24,50 a Luca", "Luca ti ha dato € 24,50", "Luca ha dato € 24,50 ad Anna" */
export function paymentText({ from, to, cents }: Transfer, me: Me) {
  const amount = formatCents(cents)
  if (from === me.member.id) return `Hai dato ${amount} ${toName(nameOf(to, me))}`
  if (to === me.member.id) return `${nameOf(from, me)} ti ha dato ${amount}`
  return `${nameOf(from, me)} ha dato ${amount} ${toName(nameOf(to, me))}`
}

/** "Pagamento di Marta ad Anna" */
export const settlementLabel = ({ paidBy, shares }: Expense, me: Me) =>
  `Pagamento di ${nameOf(paidBy, me)} ${toName(nameOf(shares[0]!.memberId, me))}`

/** "oggi", "ieri", "1 dicembre 2026" */
export function dayText(date: string, today: string) {
  if (date === today) return 'oggi'
  return date === addDays(today, -1) ? 'ieri' : fullDate(date)
}

export const expensePath = (id: string) => `/conti/spesa/${id}`
export const settlePath = ({ from, to }: Transfer) => `/conti/salda/${from}/${to}`
