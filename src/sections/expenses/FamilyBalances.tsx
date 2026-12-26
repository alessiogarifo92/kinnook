import { Frame, PrimaryButton } from '../../app/Frame.tsx'
import { ForwardIcon } from '../../app/icons.tsx'
import { MemberAvatar } from '../../app/Member.tsx'
import { Link, navigate } from '../../app/router.tsx'
import { useMe } from '../../app/session.tsx'
import { debtText, settlePath, useBalances } from './expenses.ts'
import { formatCents } from './money.ts'
import { Waiting } from './Waiting.tsx'

/** Everybody's balance, removed members included until they reach zero, and the payments that settle them. */
export function FamilyBalances() {
  const me = useMe()
  const { data, error, reload } = useBalances()
  if (!data) return <Waiting title="Saldi" back="/conti" error={error} reload={reload} />

  return (
    <Frame title="Saldi" back="/conti" primary={<PrimaryButton onClick={() => navigate('/conti/nuova')}>Aggiungi spesa</PrimaryButton>}>
      <ul className="rows expenses">
        {data.balances.map(({ memberId, cents }) => {
          const member = me.members.find(({ id }) => id === memberId)
          return (
            <li key={memberId} className="row">
              {member && <MemberAvatar member={member} />}
              <span className="row-label">
                {member?.name ?? 'Qualcuno'}
                {member?.removed && <small>Non è più in famiglia</small>}
              </span>
              <span className="balance">
                {cents === 0 ? 'in pari' : `deve ${cents > 0 ? 'avere' : 'dare'} ${formatCents(Math.abs(cents))}`}
              </span>
            </li>
          )
        })}
      </ul>
      {data.transfers.length === 0 ? (
        <p className="settled">Nessuno deve niente a nessuno.</p>
      ) : (
        <>
          <h2>In pari dopo questi pagamenti</h2>
          <ul className="rows">
            {data.transfers.map((transfer) => (
              <li key={transfer.from + transfer.to}>
                <Link className="row" href={settlePath(transfer)}>
                  <span className="row-label">{debtText(transfer, me)}</span>
                  <ForwardIcon />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </Frame>
  )
}
