import { useEffect, useState, type SubmitEvent } from 'react'
import { Field } from '../app/Field.tsx'
import { Frame, PrimaryButton } from '../app/Frame.tsx'
import { MemberChip } from '../app/Member.tsx'
import { navigate, useHash } from '../app/router.tsx'
import { useSession } from '../app/session.tsx'
import { useAction } from '../app/useAction.ts'
import { api, ApiError } from '../lib/api.ts'
import { isInstalled } from '../lib/device.ts'
import { readInviteToken } from '../lib/invite.ts'
import type { Me, Member } from '../lib/me.ts'
import { errorMessage } from '../lib/messages.ts'
import { InstallFirst } from './InstallFirst.tsx'

/** `member` is who the link lets back in, or null for a new person. */
type Invite = { family: string; member: Pick<Member, 'name' | 'color'> | null }

const isInviteError = (error: unknown) => error instanceof ApiError && error.code.startsWith('invite_')
const invalidLink = new ApiError(404, 'invite_not_found')

/**
 * Reads the invite as soon as there is a token; reading does not consume it. `error` is why it could not be read, and
 * both are undefined while waiting.
 */
function useInvite(token: string | null) {
  const [read, setRead] = useState<{ token: string; invite?: Invite; error?: unknown }>()
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!token) return
    let current = true
    api<Invite>('/join/preview', { method: 'POST', body: { token } }).then(
      (invite) => current && setRead({ token, invite }),
      (error: unknown) => current && setRead({ token, error }),
    )
    return () => {
      current = false
    }
  }, [token, attempt])

  function retry() {
    setRead(undefined)
    setAttempt(attempt + 1)
  }

  const { invite, error } = read && read.token === token ? read : {}
  /** The token turned out to be unusable after it had been read. */
  const reject = (error: unknown) => token && setRead({ token, error })

  return { invite, error, retry, reject }
}

export function Join() {
  const { session, signIn, refresh } = useSession()
  const hash = useHash()
  const [pasted, setPasted] = useState('')
  const [tapped, setTapped] = useState(false)
  // A pasted link wins over the one in the address, which may be the used one that made the user paste.
  const source = pasted.trim() || hash
  const token = readInviteToken(source)
  const { invite, error: inviteError, retry, reject } = useInvite(token)
  const { busy, error: joinError, run, clearError } = useAction()

  // What went wrong with one link says nothing about the next.
  const [lastToken, setLastToken] = useState(token)
  if (token !== lastToken) {
    setLastToken(token)
    clearError()
  }

  let problem = joinError
  if (inviteError) problem = errorMessage(inviteError)
  else if (!token && source && (tapped || !pasted)) problem = errorMessage(invalidLink)
  else if (!token && tapped) problem = 'Incolla prima il link di invito.'

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    setTapped(true)
    if (!token || !invite) return
    const form = new FormData(e.currentTarget)
    const body = invite.member
      ? { token, logOutOthers: form.has('logOutOthers') }
      : { token, name: form.get('name') }
    const before = session.status === 'in' ? session.me.member.id : null
    const known = session.status === 'in' || session.status === 'out'
    void run(async () => {
      try {
        signIn(await api<Me>('/join', { method: 'POST', body }))
      } catch (error) {
        // The answer may have been lost after the invite was redeemed: then this device is somebody new. That can be told
        // only if it was known who it was before.
        const me = await refresh()
        if (!known || !me || me.member.id === before) {
          if (!isInviteError(error)) throw error
          reject(error)
          return
        }
      }
      navigate('/', { replace: true })
    })
  }

  if (session.status === 'in' && !pasted && inviteError instanceof ApiError && inviteError.code === 'invite_used') {
    return (
      <Frame title="Entra" primary={<PrimaryButton onClick={() => navigate('/', { replace: true })}>Vai a Oggi</PrimaryButton>}>
        <h2>Sei già in famiglia</h2>
        <p>Questo link è già stato usato e non ti serve più. Su questo telefono sei:</p>
        <MemberChip member={session.me.member} />
      </Frame>
    )
  }

  const member = invite?.member
  const canRetry = inviteError !== undefined && !isInviteError(inviteError)
  return (
    <Frame
      title="Entra"
      back="/"
      error={problem}
      primary={
        canRetry ? (
          <PrimaryButton onClick={retry}>Riprova</PrimaryButton>
        ) : (
          <PrimaryButton
            type="submit"
            form="join"
            busy={busy || (token !== null && !invite && !inviteError)}
            disabled={inviteError !== undefined}
          >
            {member ? `Entra come ${member.name}` : 'Entra in famiglia'}
          </PrimaryButton>
        )
      }
    >
      {!isInstalled() && !inviteError && <InstallFirst token={token} />}
      {session.status === 'in' && !inviteError && (
        <div className="notice">
          <p>Su questo telefono sei già in famiglia. Con questo invito entri al posto di:</p>
          <MemberChip member={session.me.member} />
        </div>
      )}
      <form id="join" onSubmit={submit}>
        {!invite && <h2>Incolla il link di invito</h2>}
        {invite && <h2>{member ? `Rientra nella famiglia ${invite.family}` : `Ti invita la famiglia ${invite.family}`}</h2>}
        {!invite && <p>Chi è già in famiglia te lo manda dal suo telefono.</p>}
        {(!hash || pasted || !token || isInviteError(inviteError)) && (
          <Field
            label="Link di invito"
            value={pasted}
            readOnly={busy}
            onChange={(e) => {
              setPasted(e.currentTarget.value)
              setTapped(false)
            }}
            autoCapitalize="none"
            spellCheck={false}
          />
        )}
        {member ? (
          <>
            <label className="check">
              <input type="checkbox" name="logOutOthers" />
              Disconnetti gli altri miei telefoni
            </label>
            <p className="hint">
              Utile se ne hai perso uno. Chi è rientrato con un link tuo, o di chi hai invitato, avrà bisogno di un nuovo
              link, e gli inviti della famiglia non ancora usati smettono di funzionare.
            </p>
            <p className="hint">
              Anche il tuo calendario smette di aggiornarsi: crea poi un nuovo link nell’Agenda per collegarlo di nuovo.
            </p>
          </>
        ) : (
          <Field label="Il tuo nome" name="name" maxLength={40} autoComplete="given-name" />
        )}
      </form>
    </Frame>
  )
}
