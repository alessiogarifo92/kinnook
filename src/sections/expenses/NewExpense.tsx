import { useState } from 'react'
import { navigate } from '../../app/router.tsx'
import { useMe } from '../../app/session.tsx'
import { api, TIMEOUT_MS } from '../../lib/api.ts'
import { today } from '../../lib/dates.ts'
import { ExpenseForm } from './ExpenseForm.tsx'

export function NewExpense() {
  const { family, member, members } = useMe()
  // One id for every try, so that an expense whose answer was lost is not added twice.
  const [id] = useState(() => crypto.randomUUID())
  return (
    <ExpenseForm
      title="Nuova spesa"
      back="/conti"
      initial={{
        title: '',
        amountCents: 0,
        category: 'other',
        paidBy: member.id,
        date: today(family.timezone),
        shares: members.filter(({ removed }) => !removed).map((one) => ({ memberId: one.id, cents: 0 })),
      }}
      onSave={async (input) => {
        const signal = AbortSignal.timeout(TIMEOUT_MS)
        await api('/expenses', { method: 'POST', body: { id, ...input }, family: family.id, signal })
        navigate('/conti', { replace: true })
      }}
    />
  )
}
