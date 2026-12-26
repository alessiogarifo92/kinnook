import { useState } from 'react'
import { Field } from '../../app/Field.tsx'
import { Frame, PrimaryButton, SecondaryButton } from '../../app/Frame.tsx'
import { useMe } from '../../app/session.tsx'
import { useAction } from '../../app/useAction.ts'
import { useApi } from '../../app/useApi.ts'
import { useCopyLink } from '../../family/useCopyLink.ts'
import { api } from '../../lib/api.ts'
import { errorMessage } from '../../lib/messages.ts'

const TITLE = 'Collega'

/** Creates the secret link with which Google and Apple Calendar read the events. It can be seen only once. */
export function CalendarLink() {
  const { data, error: loadError, reload } = useApi<{ active: boolean }>('/calendar-link')
  const { family } = useMe()
  const { busy, error, run } = useAction()
  const [replacing, setReplacing] = useState(false)
  const [token, setToken] = useState<string | null>(null)

  if (token) return <NewLink token={token} />
  if (!data) {
    return (
      <Frame title={TITLE} back="/agenda" primary={loadError !== undefined && <PrimaryButton onClick={reload}>Riprova</PrimaryButton>}>
        {loadError === undefined ? <p role="status">Un momento…</p> : <p role="alert">{errorMessage(loadError)}</p>}
      </Frame>
    )
  }

  const create = () =>
    void run(async () => setToken((await api<{ token: string }>('/calendar-link', { method: 'POST', family: family.id })).token))

  if (replacing) {
    return (
      <Frame
        title={TITLE}
        error={error}
        primary={
          <PrimaryButton busy={busy} onClick={create}>
            Sì, crea un nuovo link
          </PrimaryButton>
        }
      >
        <h2>Creare un nuovo link?</h2>
        <p>Il nuovo link prende il posto del vecchio: quello di prima smette di funzionare, e i calendari collegati non si aggiornano più.</p>
        <div className="actions">
          <SecondaryButton onClick={() => setReplacing(false)}>Annulla</SecondaryButton>
        </div>
      </Frame>
    )
  }

  return (
    <Frame
      title={TITLE}
      back="/agenda"
      error={error}
      primary={
        data.active ? (
          <PrimaryButton onClick={() => setReplacing(true)}>Crea un nuovo link</PrimaryButton>
        ) : (
          <PrimaryButton busy={busy} onClick={create}>
            Crea link
          </PrimaryButton>
        )
      }
    >
      <h2>L’agenda in Google o Apple Calendar</h2>
      <p>Con un link personale vedi gli impegni della famiglia anche nel calendario che usi già. Per cambiarli si passa da Kinnook.</p>
      {data.active ? (
        <p>Hai già creato un link, e per sicurezza non si può rivedere. Se ti serve ancora, creane uno nuovo.</p>
      ) : (
        <p className="hint">
          Se il calendario era già collegato e non si aggiorna più, il link è stato disattivato per sicurezza: creane uno nuovo e
          collegalo di nuovo.
        </p>
      )}
    </Frame>
  )
}

function NewLink({ token }: { token: string }) {
  const url = `${window.location.origin}/api/ics/${token}`
  const { message, copy } = useCopyLink(url, 'Tieni premuto sul link e scegli Copia.')
  return (
    <Frame title={TITLE} back="/agenda" primary={<PrimaryButton onClick={() => void copy()}>Copia link</PrimaryButton>}>
      <h2>Copia adesso il tuo link</h2>
      <p>Uscendo da questa pagina non si può più rivedere. Chi ha il link legge tutti gli impegni: non condividerlo.</p>
      <Field label="Link del calendario" value={url} readOnly onFocus={(e) => e.currentTarget.select()} />
      <p role="status">{message}</p>
      <h2>Google Calendar</h2>
      <ol className="steps">
        <li>Da un computer apri calendar.google.com.</li>
        <li>Accanto ad “Altri calendari” premi + e scegli “Da URL”.</li>
        <li>Incolla il link e premi “Aggiungi calendario”.</li>
      </ol>
      <p className="hint">Google può metterci anche un giorno a mostrare le novità.</p>
      <h2>Apple Calendar</h2>
      <ol className="steps">
        <li>Sull’iPhone apri Calendario e tocca “Calendari”.</li>
        <li>Tocca “Aggiungi calendario” e scegli quello con iscrizione.</li>
        <li>Incolla il link e conferma.</li>
      </ol>
    </Frame>
  )
}
