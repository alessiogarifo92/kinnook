// Money is always a whole number of cents; nothing here computes with fractions of a euro.

/** One member's part of an expense. */
export type Share = { memberId: string; cents: number }

/**
 * The cents in an amount typed in Italian: "12,50", "12", "1.234,50". A dot before one or two last digits is a decimal
 * one, for keyboards without the comma. Before three it is the one of the thousands, unless the number starts with a zero:
 * nobody writes 500 as "0.500". Null if it is anything else.
 */
export function parseCents(text: string): number | null {
  const amount = text.replace(/^\s*€?\s*|\s*€?\s*$/g, '')
  const match = /^(\d+|[1-9]\d{0,2}(?:\.\d{3})+)?(?:,(\d{0,2}))?$/.exec(amount) ?? /^(\d+)?\.(\d{1,2})$/.exec(amount)
  if (!match || !/\d/.test(amount)) return null
  const [, euros = '0', cents = ''] = match
  return Number(euros.replaceAll('.', '') + cents.padEnd(2, '0'))
}

/** "1234,50", to go on editing it. */
export function toField(cents: number) {
  const digits = String(cents).padStart(3, '0')
  return `${digits.slice(0, -2)},${digits.slice(-2)}`
}

/** "€ 1.234,50", which never breaks on two lines. */
export const formatCents = (cents: number) => `€\u00a0${toField(cents).replace(/\B(?=(\d{3})+,)/g, '.')}`

/** Equal shares of a total. The cents left over go one each to the first members, so give them in family order. */
export function splitEqually(total: number, memberIds: string[]): Share[] {
  const left = total % memberIds.length
  const each = (total - left) / memberIds.length
  return memberIds.map((memberId, i) => ({ memberId, cents: each + (i < left ? 1 : 0) }))
}

/** Whether these are the shares that `splitEqually` gives; `familyOrder` has the ids of every member. */
export function isEqualSplit(total: number, shares: Share[], familyOrder: string[]) {
  const centsOf = new Map(shares.map(({ memberId, cents }) => [memberId, cents]))
  const equal = splitEqually(total, familyOrder.filter((id) => centsOf.has(id)))
  return equal.length === shares.length && equal.every(({ memberId, cents }) => centsOf.get(memberId) === cents)
}
