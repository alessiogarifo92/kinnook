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
  return { invite, error, retry }
}

export function Join() {
  const { session, signIn } = useSession()
  const hash = useHash()
  const [pasted, setPasted] = useState('')
  const [tapped, setTapped] = useState(false)
  // A pasted link wins over the one in the address, which may be the used one that made the user paste.
  const source = pasted.trim() || hash
  const token = readInviteToken(source)
  const { invite, error: inviteError, retry } = useInvite(token)
  const { busy, error: joinError, run } = useAction()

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
    void run(async () => {
      const me = await api<Me>('/join', { method: 'POST', body })
      signIn(me)
      navigate('/', { replace: true })
    })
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
            onChange={(e) => {
              setPasted(e.currentTarget.value)
              setTapped(false)
            }}
            autoCapitalize="none"
            spellCheck={false}
          />
        )}
        {member ? (
          <label className="check">
            <input type="checkbox" name="logOutOthers" />
            Disconnetti gli altri miei telefoni
          </label>
        ) : (
          <Field label="Il tuo nome" name="name" maxLength={40} autoComplete="given-name" />
        )}
      </form>
    </Frame>
  )
}
