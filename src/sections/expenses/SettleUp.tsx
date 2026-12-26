import { useState } from 'react'
import { Frame, PrimaryButton } from '../../app/Frame.tsx'
import { navigate } from '../../app/router.tsx'
import { useMe } from '../../app/session.tsx'
import { useAction } from '../../app/useAction.ts'
import { api, ApiError } from '../../lib/api.ts'
import { today } from '../../lib/dates.ts'
import { paymentText, useBalances } from './expenses.ts'
import { ToOverview, Waiting } from './Waiting.tsx'

/** Records that a debt has been paid, whole. Any member can do it, also for somebody who was removed. */
export function SettleUp({ from, to }: { from: string; to: string }) {
  const me = useMe()
  const { data, error: missing, reload } = useBalances()
  const { busy, error, run } = useAction()
  // One id for every try, so that a payment whose answer was lost is not recorded twice.
  const [id, setId] = useState(() => crypto.randomUUID())

  if (!data) return <Waiting title="Salda" back="/conti" error={missing} reload={reload} />
  const debt = data.transfers.find((transfer) => transfer.from === from && transfer.to === to)
  if (!debt) {
    return (
      <Frame title="Salda" back="/conti" error={error} primary={<ToOverview />}>
        <h2>Questo debito non c’è più</h2>
        <p>È già stato saldato, oppure le spese sono cambiate.</p>
      </Frame>
    )
  }

  const confirm = () =>
    run(async () => {
      try {
        const { id: family, timezone } = me.family
        await api('/settlements', { method: 'POST', body: { id, ...debt, date: today(timezone) }, family })
      } catch (e) {
        // Refused, so not recorded: what comes next is another payment.
        if (e instanceof ApiError && e.code === 'debt_changed') {
          setId(crypto.randomUUID())
          reload()
        }
        throw e
      }
      navigate('/conti', { replace: true })
    })

  return (
    <Frame
      title="Salda"
      back="/conti"
      error={error}
      primary={
        <PrimaryButton busy={busy} onClick={() => void confirm()}>
          Sì, segna come saldato
        </PrimaryButton>
      }
    >
      <h2>{paymentText(debt, me)}?</h2>
      <p>Il debito va a zero per tutta la famiglia. L’app non sposta soldi: segna solo che il pagamento è avvenuto.</p>
    </Frame>
  )
}
