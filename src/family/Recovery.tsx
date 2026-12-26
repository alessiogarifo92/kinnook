import { useState, type SubmitEvent } from 'react'
import { Field } from '../app/Field.tsx'
import { Frame, PrimaryButton, SecondaryButton } from '../app/Frame.tsx'
import { MemberChip } from '../app/Member.tsx'
import { navigate } from '../app/router.tsx'
import { useAction } from '../app/useAction.ts'
import { api } from '../lib/api.ts'
import type { Member } from '../lib/me.ts'
import { ShareLink } from './ShareLink.tsx'

type RecoverableMember = Omit<Member, 'removed'>
type RecoverableFamily = { id: string; name: string; members: RecoverableMember[] }

/** Way back in when no phone of a family is connected any more: setup secret, member, new link. */
export function Recovery() {
  const { busy, error, run } = useAction()
  const [found, setFound] = useState<{ setupSecret: string; families: RecoverableFamily[] } | null>(null)
  const [chosen, setChosen] = useState<{ familyId: string; member: RecoverableMember } | null>(null)
  const [token, setToken] = useState<string | null>(null)

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    const setupSecret = String(new FormData(e.currentTarget).get('setupSecret'))
    void run(async () => {
      const { families } = await api<{ families: RecoverableFamily[] }>('/recovery', {
        method: 'POST',
        body: { setupSecret },
      })
      setFound({ setupSecret, families })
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
      const body = { setupSecret: found.setupSecret, familyId: chosen!.familyId, memberId: chosen!.member.id }
      setToken((await api<{ token: string }>('/recovery/link', { method: 'POST', body })).token)
    }
    return (
      <Frame
        title="Recupero"
        back="/"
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
                  member={member}
                  selected={chosen?.member.id === member.id}
                  onToggle={() => setChosen({ familyId: family.id, member })}
                />
              ))}
            </div>
          </section>
        ))}
      </Frame>
    )
  }

  return (
    <Frame
      title="Recupero"
      back="/"
      error={error}
      primary={
        <PrimaryButton type="submit" form="recovery" busy={busy}>
          Continua
        </PrimaryButton>
      }
    >
      <h2>Nessun telefono è più collegato?</h2>
      <p>Se qualcuno in famiglia usa ancora Kinnook, chiedi a lui un link. Altrimenti serve il codice di attivazione.</p>
      <form id="recovery" onSubmit={submit}>
        <Field label="Codice di attivazione" name="setupSecret" type="password" />
        <p className="hint">Il codice lo ha chi ha installato Kinnook.</p>
      </form>
    </Frame>
  )
}
