import { useEffect } from 'react'
import { CloseIcon, ShareIcon } from '../app/icons.tsx'
import { Link } from '../app/router.tsx'
import { appLink, shortAddress } from '../lib/app-link.ts'
import { QrCode } from './QrCode.tsx'
import { useShareLink } from './useShareLink.ts'

/** The whole screen for a QR code to show to somebody else. It shares the app: nobody enters the family with it. */
export function ShareApp() {
  const url = appLink()
  const { canShare, share, copy, message, failed } = useShareLink(
    { title: 'Kinnook', text: 'Kinnook, l’app gratuita per organizzare la famiglia:', url },
    'Seleziona l’indirizzo e copialo.',
  )
  useEffect(() => {
    document.title = 'Condividi Kinnook'
  }, [])

  return (
    <main className="share-app">
      <Link className="share-close" href="/famiglia" aria-label="Chiudi">
        <CloseIcon />
      </Link>
      <h1>Kinnook</h1>
      <div className="share-code">
        <QrCode text={url} label="Codice QR per aprire Kinnook" />
      </div>
      <div className="share-text">
        <p>Inquadra con la fotocamera</p>
        <p className={failed ? 'share-address whole' : 'share-address'}>{failed ? url.replace(/\/$/, '') : shortAddress(url)}</p>
        <p role="status">{message}</p>
      </div>
      <div className="share-actions">
        {canShare && (
          <button type="button" className="share-main" onClick={() => void share()}>
            <ShareIcon />
            Condividi
          </button>
        )}
        <button type="button" className={canShare ? 'share-other' : 'share-main'} onClick={() => void copy()}>
          Copia link
        </button>
      </div>
    </main>
  )
}
