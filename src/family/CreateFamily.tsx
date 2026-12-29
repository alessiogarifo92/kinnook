import { Field } from '../app/Field.tsx'
import { Frame, PrimaryButton } from '../app/Frame.tsx'
import { navigate } from '../app/router.tsx'
import { useSession } from '../app/session.tsx'
import type { Me } from '../lib/me.ts'
import { CodeAlreadySent, CodeStep } from './CodeStep.tsx'
import { EmailField, InstallFirstOnIphone } from './EmailField.tsx'
import { useCode } from './useCode.ts'

/** `step` is `codice` once the code has been sent. */
export function CreateFamily({ step }: { step: string | undefined }) {
  const { signIn } = useSession()
  const code = useCode('create', step)
  const { pending, busy, error, ask } = code

  if (step === 'codice' && pending) {
    const { email, familyName, memberName } = pending
    const create = async (typed: string) => {
      const me = await code.use<Me>('/families', { email, familyName, memberName, code: typed })
      if (!me) return
      signIn(me)
      navigate('/famiglia', { replace: true })
    }
    return <CodeStep code={code} submitLabel="Crea famiglia" onCode={create} />
  }

  return (
    <Frame
      title="Nuova famiglia"
      back="/"
      error={error}
      primary={
        <PrimaryButton type="submit" form="create-family" busy={busy}>
          Mandami il codice
        </PrimaryButton>
      }
    >
      <InstallFirstOnIphone then="crea lì la famiglia" />
      <form
        id="create-family"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          const form = new FormData(e.currentTarget)
          const read = (name: string) => String(form.get(name)).trim()
          ask({ email: read('email'), familyName: read('familyName'), memberName: read('memberName') })
        }}
      >
        <Field label="Nome della famiglia" name="familyName" maxLength={40} defaultValue={pending?.familyName} />
        <Field
          label="Il tuo nome"
          name="memberName"
          maxLength={40}
          autoComplete="given-name"
          defaultValue={pending?.memberName}
        />
        <EmailField defaultValue={pending?.email} />
      </form>
      <CodeAlreadySent code={code} />
    </Frame>
  )
}
