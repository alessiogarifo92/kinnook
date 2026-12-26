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
      <p>Per entrare ti serve il link di invito: chiedilo a chi è già in famiglia.</p>
      <div className="actions">
        <SecondaryButton onClick={() => navigate('/crea-famiglia')}>Crea una famiglia</SecondaryButton>
        <SecondaryButton onClick={() => navigate('/recupero')}>Nessuno riesce più a entrare?</SecondaryButton>
      </div>
    </Frame>
  )
}
