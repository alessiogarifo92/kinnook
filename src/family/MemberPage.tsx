import { useState } from 'react'
import { Frame, PrimaryButton, SecondaryButton } from '../app/Frame.tsx'
import { MemberChip } from '../app/Member.tsx'
import { navigate } from '../app/router.tsx'
import { useMe, useSession } from '../app/session.tsx'
import { useAction } from '../app/useAction.ts'
import { api } from '../lib/api.ts'
import type { Member } from '../lib/me.ts'

export function MemberPage({ member }: { member: Member }) {
  const isSelf = useMe().member.id === member.id
  const { refresh } = useSession()
  const { busy, error, run } = useAction()
  const [removing, setRemoving] = useState(false)

  if (removing) {
    return (
      <Frame
        title={member.name}
        error={error}
        primary={
          <PrimaryButton
            busy={busy}
            onClick={() =>
              void run(async () => {
                await api(`/members/${member.id}`, { method: 'DELETE' })
                navigate('/famiglia', { replace: true })
                await refresh()
              })
            }
          >
            Sì, togli {member.name}
          </PrimaryButton>
        }
      >
        <h2>Togliere {member.name} dalla famiglia?</h2>
        <p>
          I suoi telefoni, e quelli rientrati con un link suo o di chi ha invitato, vengono scollegati subito. Le spese e
          gli impegni già scritti restano.
        </p>
        <p>Se anche questo telefono è rientrato così, verrà scollegato: per tornare dovrai chiedere un nuovo link.</p>
        <p>
          Smettono di funzionare anche i link del calendario creati da quei telefoni. Se il tuo calendario smette di aggiornarsi, crea
          un nuovo link nell’Agenda per collegarlo di nuovo.
        </p>
        <p>Anche i link di invito non ancora usati smettono di funzionare: se servono ancora, creane di nuovi.</p>
        <div className="actions">
          <SecondaryButton onClick={() => setRemoving(false)}>Annulla</SecondaryButton>
        </div>
      </Frame>
    )
  }

  return (
    <Frame
      title={member.name}
      back="/famiglia"
      error={error}
      primary={
        <PrimaryButton
          busy={busy}
          onClick={() =>
            void run(async () => {
              const { token } = await api<{ token: string }>('/invites', { method: 'POST', body: { memberId: member.id } })
              navigate(`/famiglia/${member.id}/link#${token}`)
            })
          }
        >
          Crea link per rientrare
        </PrimaryButton>
      }
    >
      <MemberChip member={member} />
      <h2>{isSelf ? 'Un altro telefono?' : 'Telefono nuovo o perso?'}</h2>
      <p>
        {isSelf
          ? 'Crea un link e aprilo sull’altro telefono: entrerai con il tuo nome.'
          : `Crea un link e mandalo a ${member.name}: rientra con il suo nome.`}
      </p>
      {!isSelf && (
        <div className="actions">
          <SecondaryButton onClick={() => setRemoving(true)}>Togli dalla famiglia</SecondaryButton>
        </div>
      )}
    </Frame>
  )
}
