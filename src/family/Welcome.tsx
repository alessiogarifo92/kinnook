import { Frame, PrimaryButton, SecondaryButton } from '../app/Frame.tsx'
import { navigate } from '../app/router.tsx'

/** What a device sees until it joins a family. */
export function Welcome() {
  return (
    <Frame title="Kinnook" primary={<PrimaryButton onClick={() => navigate('/entra')}>Ho un invito</PrimaryButton>}>
      <h2>Calendario, spesa, conti e ricette di tutta la famiglia</h2>
      <p>Per entrare ti serve il link di invito: chiedilo a chi è già in famiglia.</p>
      <div className="actions">
        <SecondaryButton onClick={() => navigate('/crea-famiglia')}>Crea una famiglia</SecondaryButton>
        <SecondaryButton onClick={() => navigate('/recupero')}>Nessuno riesce più a entrare?</SecondaryButton>
      </div>
    </Frame>
  )
}
