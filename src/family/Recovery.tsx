import { useState, type SubmitEvent } from 'react'
import { Field } from '../app/Field.tsx'
import { Frame, PrimaryButton, SecondaryButton } from '../app/Frame.tsx'
import { MemberChip } from '../app/Member.tsx'
import { navigate } from '../app/router.tsx'
import { useAction } from '../app/useAction.ts'
import { api } from '../lib/api.ts'
import type { Member } from '../lib/me.ts'
import { ShareLink } from './ShareLink.tsx'

type RecoverableFamily = { id: string; name: string; members: Member[] }

/** Way back in when no phone of a family is connected any more: recovery secret, member, new link. */
export function Recovery() {
  const { busy, error, run } = useAction()
  const [found, setFound] = useState<{ recoverySecret: string; families: RecoverableFamily[] } | null>(null)
  const [chosen, setChosen] = useState<{ familyId: string; member: Member } | null>(null)
  const [token, setToken] = useState<string | null>(null)

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    const recoverySecret = String(new FormData(e.currentTarget).get('recoverySecret'))
    void run(async () => {
      const { families } = await api<{ families: RecoverableFamily[] }>('/recovery', {
        method: 'POST',
        body: { recoverySecret },
      })
      setFound({ recoverySecret, families })
    })
  }

  if (token && chosen) {
    return (
      <ShareLink token={token} back="/" memberName={chosen.member.name}>
        <SecondaryButton onClick={() => navigate(`/entra#${token}`)}>Entra su questo telefono</SecondaryButton>
      </ShareLink>
    )
  }

  if (found) {
    const createLink = async () => {
      const body = { recoverySecret: found.recoverySecret, familyId: chosen!.familyId, memberId: chosen!.member.id }
      setToken((await api<{ token: string }>('/recovery/link', { method: 'POST', body })).token)
    }
    return (
      <Frame
        title="Recupero"
        back="/recupero"
        error={error}
        primary={
          <PrimaryButton busy={busy} disabled={!chosen} onClick={() => void run(createLink)}>
            Crea link per rientrare
          </PrimaryButton>
        }
      >
        <p>{found.families.length > 0 ? 'Chi deve rientrare?' : 'Non c’è ancora nessuna famiglia da recuperare.'}</p>
        {found.families.map((family) => (
          <section key={family.id}>
            <h2>{family.name}</h2>
            <div className="chips">
              {family.members.map((member) => (
                <MemberChip
                  key={member.id}
                  member={member.removed ? { ...member, name: `${member.name} (fuori dalla famiglia)` } : member}
                  selected={chosen?.member.id === member.id}
                  onToggle={() => setChosen({ familyId: family.id, member })}
                />
              ))}
            </div>
          </section>
        ))}
        {chosen?.member.removed && <p className="hint">Con il nuovo link {chosen.member.name} torna in famiglia.</p>}
      </Frame>
    )
  }

  return (
    <Frame
      title="Recupero"
      back="/recupero"
      error={error}
      primary={
        <PrimaryButton type="submit" form="recovery" busy={busy}>
          Continua
        </PrimaryButton>
      }
    >
      <h2>Nessun telefono è più collegato?</h2>
      <p>Se qualcuno in famiglia usa ancora Kinnook, chiedi a lui un link. Se hai creato tu la famiglia, rientra con la tua email. Altrimenti serve il codice di recupero.</p>
      <form id="recovery" onSubmit={submit}>
        <Field label="Codice di recupero" name="recoverySecret" type="password" />
        <p className="hint">Lo ha chi ha installato Kinnook, e non va condiviso: apre ogni famiglia.</p>
      </form>
    </Frame>
  )
}
