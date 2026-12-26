import type { ReactNode } from 'react'
import { Field } from '../app/Field.tsx'
import { Frame, PrimaryButton, SecondaryButton } from '../app/Frame.tsx'
import { inviteLink } from '../lib/invite.ts'
import { useCopyLink } from './useCopyLink.ts'

type ShareLinkProps = {
  token: string
  back: string
  /** Name of the member the link lets back in; without it the link is for a new person. */
  memberName?: string
  /** More actions, below the link. */
  children?: ReactNode
}

/** Shows a fresh invite link and hands it to the share sheet of the phone, or to the clipboard. */
export function ShareLink({ token, back, memberName, children }: ShareLinkProps) {
  const { message, copy } = useCopyLink(token, 'Tieni premuto sul link e scegli Copia.')
  const url = inviteLink(token)
  const canShare = typeof navigator.share === 'function'

  async function share() {
    try {
      await navigator.share({ text: 'Entra nella nostra famiglia su Kinnook:', url })
    } catch (error) {
      // Closing the share sheet is not a failure; for anything else there is the clipboard.
      if (!(error instanceof DOMException && error.name === 'AbortError')) await copy()
    }
  }

  return (
    <Frame
      title="Invito"
      back={back}
      primary={
        <PrimaryButton onClick={() => void (canShare ? share() : copy())}>
          {canShare ? 'Condividi link' : 'Copia link'}
        </PrimaryButton>
      }
    >
      <h2>{memberName ? `Manda questo link a ${memberName}` : 'Manda questo link a chi vuoi aggiungere'}</h2>
      <p>
        {memberName ? `Chi lo apre entra come ${memberName}. ` : ''}Vale 7 giorni e si può usare una volta sola.
      </p>
      <Field label="Link di invito" value={url} readOnly onFocus={(e) => e.currentTarget.select()} />
      <div className="actions">
        {canShare && <SecondaryButton onClick={() => void copy()}>Copia link</SecondaryButton>}
        {children}
      </div>
      <p role="status">{message}</p>
    </Frame>
  )
}
