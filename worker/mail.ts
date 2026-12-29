import { connect } from 'cloudflare:sockets'

/**
 * The only module that knows how an email leaves Kinnook: SMTP of a dedicated Gmail account, with an app password. To
 * change provider, replace what is behind `sendMail`.
 */
export type Mail = { to: string; subject: string; text: string }

type Stage = 'config' | 'address' | 'connect' | 'greeting' | 'hello' | 'login' | 'sender' | 'recipient' | 'data' | 'message'

/** `code` is the reply of the server, 0 without one. Its text is left out: it can hold an address. */
export class MailError extends Error {
  readonly stage: Stage
  readonly code: number

  constructor(stage: Stage, code = 0) {
    super(`mail failed at ${stage}: ${code}`)
    this.name = 'MailError'
    this.stage = stage
    this.code = code
  }
}

const HOST = 'smtp.gmail.com'
const TIMEOUT_MS = 10_000
/** What fits in one encoded word of a header, which is 75 characters at most. */
const WORD_BYTES = 45

const encoder = new TextEncoder()
const base64 = (text: string) => btoa(String.fromCharCode(...encoder.encode(text)))

/** Plain ASCII without spaces, controls or brackets: nothing that could add a header or an SMTP command. */
const isSafeAddress = (address: string) => /^[!-;=?-~]+@[!-;=?-~]+$/.test(address) && address.length <= 254

/** A header value with any character (RFC 2047), never cutting one in two. */
function encodeHeader(value: string) {
  const words = ['']
  for (const char of value) {
    if (encoder.encode(words.at(-1)! + char).length > WORD_BYTES) words.push('')
    words[words.length - 1] += char
  }
  return words.map((word) => `=?UTF-8?B?${base64(word)}?=`).join('\r\n ')
}

export function formatMail(from: string, { to, subject, text }: Mail, now: Date) {
  return [
    `From: Kinnook <${from}>`,
    `To: <${to}>`,
    `Subject: ${encodeHeader(subject)}`,
    `Date: ${now.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${crypto.randomUUID()}@${from.split('@')[1]}>`,
    'Auto-Submitted: auto-generated',
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    // Base64 has no dots, so no line can end the message early.
    ...(base64(text).match(/.{1,76}/g) ?? []),
  ].join('\r\n')
}

type Connection = Pick<Socket, 'readable' | 'writable' | 'close'>
const openGmail = (): Connection => connect({ hostname: HOST, port: 465 }, { secureTransport: 'on', allowHalfOpen: false })

async function converse(connection: Connection, user: string, password: string, mail: Mail) {
  const reader = connection.readable.getReader()
  const writer = connection.writable.getWriter()
  const decoder = new TextDecoder()
  let received = ''

  /** Code of the next reply. A reply can have many lines: only the last one has a space after the code. */
  async function reply(stage: Stage) {
    for (;;) {
      const last = /^(\d{3})(?: .*)?\r\n/m.exec(received)
      if (last) {
        received = received.slice(last.index + last[0].length)
        return Number(last[1])
      }
      const { done, value } = await reader.read().catch(() => {
        throw new MailError(stage === 'greeting' ? 'connect' : stage)
      })
      if (done) throw new MailError(stage)
      received += decoder.decode(value as Uint8Array, { stream: true })
    }
  }

  async function step(stage: Stage, line: string | null, expected: number) {
    if (line !== null) await writer.write(encoder.encode(`${line}\r\n`))
    const code = await reply(stage)
    if (code !== expected) throw new MailError(stage, code)
  }

  await step('greeting', null, 220)
  await step('hello', 'EHLO kinnook', 250)
  await step('login', `AUTH PLAIN ${base64(`\0${user}\0${password}`)}`, 235)
  await step('sender', `MAIL FROM:<${user}>`, 250)
  await step('recipient', `RCPT TO:<${mail.to}>`, 250)
  await step('data', 'DATA', 354)
  await step('message', `${formatMail(user, mail, new Date())}\r\n.`, 250)
  // The message is accepted: whatever happens to the goodbye changes nothing.
  await writer.write(encoder.encode('QUIT\r\n')).catch(() => {})
}

/**
 * LOCAL_MAIL_PORT is set only by `npm run dev` and the browser tests (vite.config.ts): the mailbox of this computer gets
 * the email instead of Gmail. On a deployed Worker that address leads nowhere, so a code could never get out this way.
 */
export type MailSecrets = { GMAIL_USER?: string; GMAIL_APP_PASSWORD?: string; LOCAL_MAIL_PORT?: string }

const openLocal = (port: string) => (): Connection =>
  connect({ hostname: '127.0.0.1', port: Number(port) }, { secureTransport: 'off', allowHalfOpen: false })

/** Whether there is an account to send from. */
export const canSendMail = (env: MailSecrets) =>
  Boolean(env.LOCAL_MAIL_PORT || (env.GMAIL_USER?.trim() && env.GMAIL_APP_PASSWORD?.trim()))

/** Sends one email, or throws a MailError. Accepted by Gmail does not mean delivered. */
export async function sendMail(env: MailSecrets, mail: Mail, open = openGmail, timeoutMs = TIMEOUT_MS): Promise<void> {
  if (env.LOCAL_MAIL_PORT) {
    const local = { GMAIL_USER: 'kinnook@localhost', GMAIL_APP_PASSWORD: 'local' }
    return sendMail(local, mail, openLocal(env.LOCAL_MAIL_PORT), timeoutMs)
  }
  const user = env.GMAIL_USER?.trim() ?? ''
  // Google shows the app password in groups of four letters.
  const password = env.GMAIL_APP_PASSWORD?.replace(/\s/g, '') ?? ''
  if (!isSafeAddress(user) || !password) throw new MailError('config')
  if (!isSafeAddress(mail.to)) throw new MailError('address')

  const connection = open()
  let timer: ReturnType<typeof setTimeout> | null = null
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new MailError('connect')), timeoutMs)
  })
  const sending = converse(connection, user, password, mail)
  // After a timeout, closing the connection makes this fail too, with nobody waiting for it.
  sending.catch(() => {})
  try {
    await Promise.race([sending, late])
  } catch (error) {
    throw error instanceof MailError ? error : new MailError('connect')
  } finally {
    clearTimeout(timer)
    await Promise.resolve(connection.close()).catch(() => {})
  }
}
