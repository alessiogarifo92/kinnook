import type { SubmitEvent } from 'react'
import { Field } from '../app/Field.tsx'
import { Frame, PrimaryButton } from '../app/Frame.tsx'
import { navigate } from '../app/router.tsx'
import { useSession } from '../app/session.tsx'
import { useAction } from '../app/useAction.ts'
import { api } from '../lib/api.ts'
import type { Me } from '../lib/me.ts'

export function CreateFamily() {
  const { signIn } = useSession()
  const { busy, error, run } = useAction()

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    const body = Object.fromEntries(new FormData(e.currentTarget))
    void run(async () => {
      const me = await api<Me>('/families', { method: 'POST', body })
      signIn(me)
      navigate('/famiglia', { replace: true })
    })
  }

  return (
    <Frame
      title="Nuova famiglia"
      back="/"
      error={error}
      primary={
        <PrimaryButton type="submit" form="create-family" busy={busy}>
          Crea famiglia
        </PrimaryButton>
      }
    >
      <form id="create-family" onSubmit={submit}>
        <Field label="Nome della famiglia" name="familyName" maxLength={40} />
        <Field label="Il tuo nome" name="memberName" maxLength={40} autoComplete="given-name" />
        <Field label="Codice di attivazione" name="setupSecret" type="password" />
        <p className="hint">Il codice lo ha chi ha installato Kinnook. Non condividerlo: gli altri entrano con un link di invito.</p>
      </form>
    </Frame>
  )
}
