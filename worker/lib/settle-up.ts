/** Positive: the family owes them. Negative: they owe the family. */
export type Balance = { memberId: string; cents: number }

export type Transfer = { from: string; to: string; cents: number }

/**
 * Who should pay whom so that everybody ends at zero, in fewer payments than there are people. The balances must add up
 * to zero and always come in the same order: then making one of the payments leaves the others exactly as they were.
 */
export function suggestTransfers(balances: Balance[]): Transfer[] {
  const debtors = balances.filter(({ cents }) => cents < 0).map(({ memberId, cents }) => ({ memberId, left: -cents }))
  const creditors = balances.filter(({ cents }) => cents > 0).map(({ memberId, cents }) => ({ memberId, left: cents }))
  const transfers: Transfer[] = []
  while (debtors[0] && creditors[0]) {
    const [debtor] = debtors
    const [creditor] = creditors
    const cents = Math.min(debtor.left, creditor.left)
    transfers.push({ from: debtor.memberId, to: creditor.memberId, cents })
    debtor.left -= cents
    creditor.left -= cents
    if (debtor.left === 0) debtors.shift()
    if (creditor.left === 0) creditors.shift()
  }
  return transfers
}
