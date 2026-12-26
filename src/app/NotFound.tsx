import { Frame, PrimaryButton } from './Frame.tsx'
import { navigate } from './router.tsx'

export function NotFound() {
  return (
    <Frame
      title="Pagina non trovata"
      primary={<PrimaryButton onClick={() => navigate('/')}>Vai a Oggi</PrimaryButton>}
    >
      <p>Questo indirizzo non esiste. Forse il link è incompleto.</p>
    </Frame>
  )
}
