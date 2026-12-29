import type { Context } from 'hono'
import type { AppEnv } from './env.ts'
import { apiError } from './lib/errors.ts'
import { keyedHash } from './lib/tokens.ts'
import { canSendMail, MailError, sendMail } from './mail.ts'
import { countAttempts, limitAttempts, thisClient } from './rate-limit.ts'
import { MIN_SECRET_LENGTH } from './secrets.ts'

/** What a code is good for. One asked to create a family opens no existing one. */
export type Purpose = 'create' | 'recover'

const CODE_MS = 10 * 60 * 1000
const MAX_ATTEMPTS = 5

/** A code that has just been checked. `USABLE_CODE` says, inside a batch, that nobody has used it since. */
export type CheckedCode = { emailHash: string; purpose: Purpose; codeHash: string }

/** SQL condition of a checked code that is still there. Bind the three fields of CheckedCode, in order, as ?1 to ?3. */
export const USABLE_CODE = 'email_hash = ?1 AND purpose = ?2 AND code_hash = ?3'

/** The statement that uses a code up: it returns a row only the first time. Put it last in the batch. */
export const consumeCode = (db: D1Database, { emailHash, purpose, codeHash }: CheckedCode) =>
  db.prepare(`DELETE FROM email_codes WHERE ${USABLE_CODE} RETURNING purpose`).bind(emailHash, purpose, codeHash)

/**
 * The same answer for a code that is wrong, expired, used, or was never sent: another one would tell anybody who tries an
 * address whether its owner is waiting for a code.
 */
export const wrongCode = () => apiError(403, 'wrong_code')

/** One plain address, in lower case: written with other capitals it is still the same mailbox. */
export function readEmail(value: unknown) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : ''
  const isAddress = /^[^\s@<>()[\]\\,;:"]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(email) && /^[!-~]+$/.test(email)
  if (!isAddress || email.length > 254) throw apiError(400, 'invalid_email')
  return email
}

function hashSecret(env: Env) {
  // The types promise a string, but nothing forces a deployed Worker to have it.
  const secret: string | undefined = env.EMAIL_HASH_SECRET
  if (!secret || secret.length < MIN_SECRET_LENGTH) throw apiError(503, 'email_disabled')
  return secret
}

const hashEmail = (secret: string, email: string) => keyedHash(secret, `email:${email}`)
const hashCode = (secret: string, purpose: Purpose, email: string, code: string) =>
  keyedHash(secret, `code:${purpose}:${code}:${email}`)

const newCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000).padStart(6, '0')

function codeMail(to: string, purpose: Purpose, code: string) {
  const shown = `${code.slice(0, 3)} ${code.slice(3)}`
  return {
    to,
    subject: `${shown} è il tuo codice per Kinnook`,
    text: `Ciao,

scrivi questo codice in Kinnook per ${purpose === 'create' ? 'creare la tua famiglia' : 'rientrare nella tua famiglia'}:

${shown}

Vale 10 minuti e si usa una volta sola. Non darlo a nessuno.

Se non l’hai chiesto tu, ignora questa email.
`,
  }
}

/** One mailbox can have many addresses; the limits count them together. */
function mailboxOf(email: string) {
  const [name = '', domain = ''] = email.split('@')
  const plain = name.split('+')[0]!
  return /^(gmail|googlemail)\.com$/.test(domain) ? `${plain.replaceAll('.', '')}@gmail.com` : `${plain}@${domain}`
}

const REACHED = {
  askCode: 'too_many_attempts',
  askCodeDay: 'too_many_emails',
  emailCodes: 'too_many_codes',
  emailCodesDay: 'too_many_emails',
  createCodes: 'too_many_emails',
  recoverCodes: 'too_many_emails',
} as const

/**
 * Sends a new code. It goes also to an address that no family knows, and the answer is the same: only who reads that
 * mailbox can find out.
 */
export async function sendCode(c: Context<AppEnv>, purpose: Purpose, email: string) {
  const secret = hashSecret(c.env)
  if (!canSendMail(c.env)) throw apiError(503, 'email_disabled')
  const client = thisClient(c)
  const mailbox = await hashEmail(secret, mailboxOf(email))
  const whose = { askCode: client, askCodeDay: client, emailCodes: mailbox, emailCodesDay: mailbox }
  // The browser tests send more than Gmail would, to a mailbox on this computer.
  const everybody = c.env.LOCAL_MAIL_PORT ? {} : { [`${purpose}Codes` as const]: '' }
  const reached = await countAttempts<keyof typeof REACHED>(c.env, { ...whose, ...everybody }, Date.now())
  if (reached) throw apiError(429, REACHED[reached])

  const code = newCode()
  try {
    await sendMail(c.env, codeMail(email, purpose, code))
  } catch (error) {
    if (!(error instanceof MailError)) throw error
    // Only the step and the reply code: no address.
    console.error(error.message)
    throw error.stage === 'config' ? apiError(503, 'email_disabled') : apiError(502, 'email_failed')
  }
  // Only now, so that an email that does not leave does not void the code before.
  const { DB } = c.env
  const now = Date.now()
  await DB.batch([
    DB.prepare('DELETE FROM email_codes WHERE expires_at <= ?').bind(new Date(now).toISOString()),
    DB.prepare('INSERT OR REPLACE INTO email_codes (email_hash, purpose, code_hash, expires_at) VALUES (?, ?, ?, ?)').bind(
      await hashEmail(secret, email),
      purpose,
      await hashCode(secret, purpose, email, code),
      new Date(now + CODE_MS).toISOString(),
    ),
  ])
}

/** Lets only who has the latest code of this email go on. It does not use the code up: see `consumeCode`. */
export async function checkCode(c: Context<AppEnv>, purpose: Purpose, email: string, given: unknown): Promise<CheckedCode> {
  const secret = hashSecret(c.env)
  // As the email shows it, with a space in the middle.
  const code = typeof given === 'string' ? given.replace(/\s/g, '') : ''
  if (!/^\d{6}$/.test(code)) throw apiError(400, 'invalid_code')
  await limitAttempts(c, 'checkCode')

  const checked = { emailHash: await hashEmail(secret, email), purpose, codeHash: await hashCode(secret, purpose, email, code) }
  // One statement, so that attempts made together are all counted.
  const found = await c.env.DB.prepare(
    `UPDATE email_codes SET attempts = attempts + (code_hash <> ?3)
     WHERE email_hash = ?1 AND purpose = ?2 AND expires_at > ?4 AND attempts < ?5
     RETURNING code_hash = ?3 AS is_right`,
  )
    .bind(checked.emailHash, purpose, checked.codeHash, new Date().toISOString(), MAX_ATTEMPTS)
    .first<{ is_right: number }>()
  if (!found?.is_right) throw wrongCode()
  return checked
}
