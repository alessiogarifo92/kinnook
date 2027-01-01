import { useEffect, useState } from 'react'
import { Frame, PrimaryButton, SecondaryButton } from '../app/Frame.tsx'
import { ForwardIcon } from '../app/icons.tsx'
import { MemberAvatar } from '../app/Member.tsx'
import { Link, navigate } from '../app/router.tsx'
import { useMe, useSession } from '../app/session.tsx'
import { useAction } from '../app/useAction.ts'
import { api } from '../lib/api.ts'
import { appLink } from '../lib/app-link.ts'
import { useUnsentChanges } from '../sections/shopping/ShoppingProvider.tsx'
import { QrCode } from './QrCode.tsx'

export function Members() {
  const { family, member: self, members } = useMe()
  const { refresh, logOut } = useSession()
  const { busy, error, run } = useAction()
  const [leaving, setLeaving] = useState(false)
  const { unsent, flush } = useUnsentChanges()
  /** Sending the waiting changes was tried, and some are left. */
  const [stuck, setStuck] = useState(false)

  // Someone may have joined since the app was opened.
  useEffect(() => void refresh(), [refresh])

  function leave() {
    setLeaving(true)
    void flush().then((sent) => setStuck(!sent))
  }

  if (leaving) {
    return (
      <Frame
        title="Famiglia"
        error={error}
        primary={
          <PrimaryButton
            busy={busy}
            onClick={() =>
              void run(async () => {
                // Logging out deletes them: only after the warning was on screen.
                if (!(await flush()) && !stuck) {
                  setStuck(true)
                  return
                }
                await logOut()
                navigate('/', { replace: true })
              })
            }
          >
            Sì, esci
          </PrimaryButton>
        }
      >
        {stuck && unsent && (
          <div className="notice">
            <p role="status">
              Alcune modifiche alla lista della spesa non sono ancora partite da questo telefono: se esci ora si perdono.
            </p>
          </div>
        )}
        <h2>Uscire da questo telefono?</h2>
        <p>Per rientrare ti servirà un nuovo link da chi è in famiglia. Le cose della famiglia restano al loro posto.</p>
        <div className="actions">
          <SecondaryButton onClick={() => setLeaving(false)}>Annulla</SecondaryButton>
        </div>
      </Frame>
    )
  }

  return (
    <Frame
      title="Famiglia"
      back="/"
      error={error}
      primary={
        <PrimaryButton
          busy={busy}
          onClick={() =>
            void run(async () => {
              const { token } = await api<{ token: string }>('/invites', { method: 'POST', body: {} })
              navigate(`/famiglia/invito#${token}`)
            })
          }
        >
          Aggiungi persona
        </PrimaryButton>
      }
    >
      <Link className="share-row" href="/famiglia/condividi">
        <QrCode text={appLink()} />
        <span className="row-label">
          <strong>Condividi Kinnook</strong>
          <small>Codice QR o link</small>
        </span>
        <ForwardIcon />
      </Link>
      <h2>{family.name}</h2>
      <ul className="rows">
        {members
          .filter((member) => !member.removed)
          .map((member) => (
            <li key={member.id}>
              <Link className="row" href={`/famiglia/${member.id}`}>
                <MemberAvatar member={member} />
                <span className="row-label">{member.name}</span>
                {member.id === self.id && <small>Tu</small>}
                <ForwardIcon />
              </Link>
            </li>
          ))}
      </ul>
      <div className="actions">
        <SecondaryButton onClick={leave}>Esci da questo telefono</SecondaryButton>
      </div>
    </Frame>
  )
}
