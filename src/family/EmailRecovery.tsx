import { useState } from 'react'
import { Choice } from '../app/Choices.tsx'
import { Frame, PrimaryButton, QuietButton, SecondaryButton } from '../app/Frame.tsx'
import { navigate } from '../app/router.tsx'
import { useSession } from '../app/session.tsx'
import { ApiError } from '../lib/api.ts'
import type { Me } from '../lib/me.ts'
import { CodeAlreadySent, CodeStep } from './CodeStep.tsx'
import { EmailField, InstallFirstOnIphone } from './EmailField.tsx'
import { useCode } from './useCode.ts'

type Answer = { me: Me } | { families: { id: string; name: string }[] }

/** Way back in for who created a family: a code sent to the same email. `step` is `codice` once it has been sent. */
export function EmailRecovery({ step }: { step: string | undefined }) {
  const { signIn } = useSession()
  const code = useCode('recover', step)
  const { pending, busy, error, run, ask } = code
  const [found, setFound] = useState<{ code: string; logOutOthers: boolean; families: { id: string; name: string }[] } | null>(null)
  const [familyId, setFamilyId] = useState<string | null>(null)
  /** The confirmed email that no family knows. */
  const [unknown, setUnknown] = useState<string | null>(null)

  async function recover(body: { code: string; logOutOthers: boolean; familyId?: string | null }) {
    const { email } = pending!
    let answer: Answer | null
    try {
      answer = await code.use<Answer>('/recovery/email', { email, ...body })
    } catch (e) {
      // The code ran out while they were choosing: back to where another one can be asked.
      if (e instanceof ApiError && e.code === 'wrong_code') setFound(null)
      if (!(e instanceof ApiError && e.code === 'no_family')) throw e
      code.forget()
      setFound(null)
      return setUnknown(email)
    }
    if (!answer) return
    if ('families' in answer) return setFound({ ...body, families: answer.families })
    signIn(answer.me)
    navigate('/', { replace: true })
  }

  if (step === 'codice' && unknown) {
    const again = () => {
      setUnknown(null)
      navigate('/recupero', { replace: true })
    }
    return (
      <Frame title="Rientra" back="/" primary={<PrimaryButton onClick={again}>Prova un’altra email</PrimaryButton>}>
        <h2>Con questa email non c’è nessuna famiglia</h2>
        <p className="sent-to">
          Hai confermato <b>{unknown}</b>, ma nessuna famiglia è stata creata con questo indirizzo.
        </p>
        <div className="actions">
          <SecondaryButton onClick={() => navigate('/crea-famiglia')}>Crea una famiglia</SecondaryButton>
          <SecondaryButton onClick={() => navigate('/entra')}>Ho un invito</SecondaryButton>
        </div>
      </Frame>
    )
  }

  if (step === 'codice' && pending && found) {
    return (
      <Frame
        title="Rientra"
        back="/"
        error={error}
        primary={
          <PrimaryButton type="submit" form="choose-family" busy={busy} disabled={!familyId}>
            Rientra
          </PrimaryButton>
        }
      >
        <h2>In quale famiglia vuoi rientrare?</h2>
        <form
          id="choose-family"
          onSubmit={(e) => {
            e.preventDefault()
            void run(() => recover({ code: found.code, logOutOthers: found.logOutOthers, familyId }))
          }}
        >
          <div className="chips">
            {found.families.map(({ id, name }) => (
              <Choice key={id} selected={id === familyId} onSelect={() => setFamilyId(id)}>
                {name}
              </Choice>
            ))}
          </div>
        </form>
      </Frame>
    )
  }

  if (step === 'codice' && pending) {
    return <CodeStep code={code} submitLabel="Rientra" onCode={(typed, logOutOthers) => recover({ code: typed, logOutOthers })} />
  }

  return (
    <Frame
      title="Rientra"
      back="/"
      error={error}
      primary={
        <PrimaryButton type="submit" form="recovery-email" busy={busy}>
          Mandami il codice
        </PrimaryButton>
      }
    >
      <InstallFirstOnIphone then="rientra da lì" />
      <h2>Hai creato tu la famiglia?</h2>
      <p>Scrivi l’email che hai usato: ti mandiamo un codice per rientrare.</p>
      <form
        id="recovery-email"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          setFound(null)
          setUnknown(null)
          ask({ email: String(new FormData(e.currentTarget).get('email')).trim() })
        }}
      >
        <EmailField defaultValue={pending?.email} returning />
      </form>
      <CodeAlreadySent code={code} />
      <section className="aside">
        <h2>Ti avevano invitato?</h2>
        <p>Chiedi un nuovo link a chi è ancora in famiglia.</p>
      </section>
      <div className="actions">
        <QuietButton onClick={() => navigate('/recupero/installazione')}>Ho un codice di recupero</QuietButton>
      </div>
    </Frame>
  )
}
