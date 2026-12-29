import { useEffect, useState } from 'react'
import { Field } from '../app/Field.tsx'
import { Frame, PrimaryButton, QuietButton, SecondaryButton } from '../app/Frame.tsx'
import { navigate } from '../app/router.tsx'
import { ApiError } from '../lib/api.ts'
import { codePath, PATHS } from './pending.ts'
import type { useCode } from './useCode.ts'

/** Emails can take a moment, and a new code makes the one before useless. */
const WAIT_MS = 60_000

/** Whether a minute has passed since the last code left. */
function useCanAskAgain(sentAt: number) {
  const [now, setNow] = useState(() => Date.now())
  const left = sentAt + WAIT_MS - now
  useEffect(() => {
    if (left <= 0) return
    const timer = setTimeout(() => setNow(Date.now()), Math.min(left, WAIT_MS))
    return () => clearTimeout(timer)
  }, [left])
  return left <= 0
}

type Props = {
  code: ReturnType<typeof useCode>
  /** What the right code does, on the button. */
  submitLabel: string
  onCode: (code: string, logOutOthers: boolean) => Promise<void>
}

/** The screen where the code sent by email is typed. */
export function CodeStep({ code: { pending, busy, error, run, askAgain }, submitLabel, onCode }: Props) {
  const { purpose, email, sentAt } = pending!
  const [firstSentAt] = useState(sentAt)
  const [isWrong, setIsWrong] = useState(false)
  const canAskAgain = useCanAskAgain(sentAt)
  const back = PATHS[purpose]

  return (
    <Frame
      title="Il tuo codice"
      back={back}
      error={error}
      primary={
        <PrimaryButton type="submit" form="code" busy={busy}>
          {submitLabel}
        </PrimaryButton>
      }
    >
      <h2>Scrivi il codice che ti è arrivato</h2>
      <p className="sent-to" role="status">
        {sentAt === firstSentAt ? (
          <>
            Lo abbiamo mandato a <b>{email}</b>. Vale 10 minuti.
          </>
        ) : (
          <>
            Ne abbiamo mandato uno nuovo a <b>{email}</b>. Quello di prima non vale più.
          </>
        )}
      </p>
      <form
        id="code"
        className="code-form"
        onSubmit={(e) => {
          e.preventDefault()
          // Pasted from the email, it has a space in the middle.
          const input = e.currentTarget.elements.namedItem('code') as HTMLInputElement
          const logOutOthers = new FormData(e.currentTarget).has('logOutOthers')
          const typed = input.value.replace(/\D/g, '')
          void run(async () => {
            setIsWrong(false)
            try {
              if (typed.length !== 6) throw new ApiError(400, 'invalid_code')
              await onCode(typed, logOutOthers)
            } catch (e) {
              if (e instanceof ApiError && (e.code === 'wrong_code' || e.code === 'invalid_code')) {
                setIsWrong(true)
                // Ready to be typed over.
                input.select()
              }
              throw e
            }
          })
        }}
      >
        <Field
          // Empty again for a new code.
          key={sentAt}
          label="Codice di 6 cifre"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={12}
          aria-invalid={isWrong && error !== null}
        />
        <p className="hint">
          Non lo vedi? Guarda anche nello spam. {!canAskAgain && 'Tra un minuto puoi chiederne un altro.'}
        </p>
        {purpose === 'recover' && (
          <>
            <label className="check">
              <input type="checkbox" name="logOutOthers" />
              Disconnetti gli altri miei telefoni
            </label>
            <p className="hint">Utile se ne hai perso uno.</p>
          </>
        )}
      </form>
      <div className="actions">
        <SecondaryButton disabled={busy || !canAskAgain} onClick={askAgain}>
          Manda un nuovo codice
        </SecondaryButton>
        <QuietButton onClick={() => navigate(back)}>Cambia email</QuietButton>
      </div>
    </Frame>
  )
}

/** On the form: back to the code that has already been sent, without asking for another. */
export function CodeAlreadySent({ code: { pending } }: Pick<Props, 'code'>) {
  if (!pending) return null
  return (
    <div className="actions">
      <QuietButton onClick={() => navigate(codePath(pending.purpose))}>Scrivi il codice già ricevuto</QuietButton>
    </div>
  )
}
