import { Field } from '../app/Field.tsx'
import { isInstalled, isIos } from '../lib/device.ts'

/** The email that gets the code, and what Kinnook does with it. */
export function EmailField({ defaultValue, returning = false }: { defaultValue: string | undefined; returning?: boolean }) {
  return (
    <>
      <Field
        label="La tua email"
        name="email"
        type="email"
        autoComplete="email"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={254}
        defaultValue={defaultValue}
      />
      <p className="hint">
        L’email serve solo a mandarti il codice{!returning && ', adesso e se un giorno dovrai rientrare'}. Kinnook non salva
        l’indirizzo.
      </p>
    </>
  )
}

/** On an iPhone the installed app does not share its session with the browser: whoever starts there starts over. */
export function InstallFirstOnIphone({ then }: { then: string }) {
  if (!isIos() || isInstalled()) return null
  return (
    <section className="notice">
      <h2>Prima installa Kinnook</h2>
      <p>Tocca Condividi e poi «Aggiungi alla schermata Home». Apri Kinnook dalla nuova icona e {then}.</p>
    </section>
  )
}
