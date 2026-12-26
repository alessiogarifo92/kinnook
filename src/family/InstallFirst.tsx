import { SecondaryButton } from '../app/Frame.tsx'
import { isIos } from '../lib/device.ts'
import { inviteLink } from '../lib/invite.ts'
import { useCopyLink } from './useCopyLink.ts'

/**
 * On an iPhone the installed app does not share its session with the browser, so an invite redeemed in the browser is
 * lost for the app: whoever opens the link must install first and paste the link there.
 */
export function InstallFirst({ token }: { token: string | null }) {
  const { message, copy } = useCopyLink(inviteLink(token ?? ''), 'Copialo dal messaggio che hai ricevuto.')
  return (
    <section className="notice">
      <h2>Prima installa, poi incolla</h2>
      <p>
        {isIos()
          ? 'Copia il link, tocca Condividi e poi «Aggiungi alla schermata Home». Apri Kinnook dalla nuova icona e incolla lì il link.'
          : 'Per avere Kinnook tra le app, copia il link, apri il menu del browser e tocca «Installa app». Poi apri Kinnook e incolla lì il link.'}
      </p>
      {token && <SecondaryButton onClick={() => void copy()}>Copia link</SecondaryButton>}
      <p role="status">{message}</p>
    </section>
  )
}
