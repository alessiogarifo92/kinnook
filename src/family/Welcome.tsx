import { Frame, PrimaryButton, SecondaryButton } from '../app/Frame.tsx'
import { navigate } from '../app/router.tsx'
import { ApiError } from '../lib/api.ts'
import { errorMessage } from '../lib/messages.ts'

/** What a device sees until it joins a family. */
export function Welcome({ ended }: { ended: boolean }) {
  return (
    <Frame title="Kinnook" primary={<PrimaryButton onClick={() => navigate('/entra')}>Ho un invito</PrimaryButton>}>
      {ended && (
        <div className="notice" role="alert">
          <p>{errorMessage(new ApiError(401, 'signed_out'))}</p>
        </div>
      )}
      <h2>Calendario, spesa, conti e ricette di tutta la famiglia</h2>
      <p>Se la tua famiglia è già su Kinnook, chiedi il link di invito. Altrimenti creala tu: basta la tua email.</p>
      <div className="actions">
        <SecondaryButton onClick={() => navigate('/crea-famiglia')}>Crea una famiglia</SecondaryButton>
        <SecondaryButton onClick={() => navigate('/recupero')}>Rientra con la tua email</SecondaryButton>
      </div>
    </Frame>
  )
}
