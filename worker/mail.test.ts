import { env } from 'cloudflare:workers'
import { expect, it } from 'vitest'
import app from './index.ts'
import { formatMail, MailError, sendMail } from './mail.ts'

const SECRETS = { GMAIL_USER: 'sender@example.com', GMAIL_APP_PASSWORD: 'abcd efgh ijkl mnop' }
const MAIL = { to: 'marta@example.com', subject: '482 913 è il tuo codice', text: 'Codice: 482 913\n.\nCiao' }
const GREETING = '220 ready\r\n'
const REPLIES = ['250-hello\r\n250 AUTH PLAIN\r\n', '235 ok\r\n', '250 ok\r\n', '250 ok\r\n', '354 go\r\n', '250 queued\r\n', '221 bye\r\n']

/** A mail server that answers each command with the next reply, and hangs once they are over. */
function server(greeting: string, replies: string[]) {
  const encoder = new TextEncoder()
  const received: string[] = []
  const state = { closed: false }
  let out!: ReadableStreamDefaultController<Uint8Array>
  const readable = new ReadableStream<Uint8Array>({
    start(controller) {
      out = controller
      if (greeting) out.enqueue(encoder.encode(greeting))
    },
  })
  const writable = new WritableStream<Uint8Array>({
    write(chunk) {
      received.push(new TextDecoder().decode(chunk))
      const reply = replies[received.length - 1]
      if (reply === 'close') out.close()
      // One byte at a time: replies do not arrive whole.
      else if (reply) for (const byte of encoder.encode(reply)) out.enqueue(Uint8Array.of(byte))
    },
  })
  const close = async () => {
    state.closed = true
  }
  return { received, state, open: () => ({ readable, writable, close }) as unknown as Socket }
}

const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: unknown) => error as MailError)
const decode = (text: string) => new TextDecoder().decode(Uint8Array.from(atob(text), (char) => char.charCodeAt(0)))

it('logs in and hands over the message', async () => {
  const gmail = server(GREETING, REPLIES)
  await sendMail(SECRETS, MAIL, gmail.open)
  expect(gmail.received[0]).toBe('EHLO kinnook\r\n')
  expect(decode(gmail.received[1]!.replace('AUTH PLAIN ', '').trim())).toBe('\0sender@example.com\0abcdefghijklmnop')
  expect(gmail.received.slice(2, 5)).toEqual(['MAIL FROM:<sender@example.com>\r\n', 'RCPT TO:<marta@example.com>\r\n', 'DATA\r\n'])
  expect(gmail.received[5]).toMatch(/\r\n\.\r\n$/)
  expect(gmail.received[6]).toBe('QUIT\r\n')
  expect(gmail.state.closed).toBe(true)
})

it.each([
  ['greeting', 554, '554 no\r\n', []],
  ['login', 535, GREETING, [REPLIES[0]!, '535-5.7.8 wrong\r\n535 5.7.8 sender@example.com\r\n']],
  ['recipient', 550, GREETING, [...REPLIES.slice(0, 3), '550 no such user\r\n']],
  ['message', 550, GREETING, [...REPLIES.slice(0, 5), '550 5.4.5 daily limit\r\n']],
  ['sender', 0, GREETING, [...REPLIES.slice(0, 2), 'close']],
])('says that it failed at %s with %i, and closes', async (stage, code, greeting, replies) => {
  const gmail = server(greeting, replies)
  const error = await failure(sendMail(SECRETS, MAIL, gmail.open))
  expect(error).toBeInstanceOf(MailError)
  expect(error).toMatchObject({ stage, code })
  expect(error!.message).not.toContain('@')
  expect(gmail.state.closed).toBe(true)
})

it('gives up on a server that does not answer', async () => {
  const gmail = server('', [])
  expect(await failure(sendMail(SECRETS, MAIL, gmail.open, 20))).toMatchObject({ stage: 'connect', code: 0 })
  expect(gmail.state.closed).toBe(true)
})

it.each(['', 'marta', 'a@b.it\r\nRCPT TO:<c@d.it>', 'a@b.it> SIZE=1', 'a b@c.it', `${'a'.repeat(250)}@b.it`])(
  'refuses the address %j before connecting',
  async (to) => {
    const open = () => expect.unreachable()
    expect(await failure(sendMail(SECRETS, { ...MAIL, to }, open))).toMatchObject({ stage: 'address' })
  },
)

it('needs both secrets', async () => {
  const open = () => expect.unreachable()
  expect(await failure(sendMail({ GMAIL_USER: SECRETS.GMAIL_USER }, MAIL, open))).toMatchObject({ stage: 'config' })
  expect(await failure(sendMail({ GMAIL_APP_PASSWORD: 'abcd' }, MAIL, open))).toMatchObject({ stage: 'config' })
})

it('writes a message that keeps every character and cannot be cut or extended', () => {
  const subject = `è${'però '.repeat(20)}\r\nBcc: other@example.com`
  const [head, body] = formatMail('sender@example.com', { ...MAIL, subject }, new Date('2026-12-27T10:00:00Z')).split('\r\n\r\n')
  const words = Array.from(head!.matchAll(/=\?UTF-8\?B\?(.+?)\?=/g))
  expect(words.map((word) => decode(word[1]!)).join('')).toBe(subject)
  for (const word of words) expect(word[0].length).toBeLessThanOrEqual(75)
  expect(head).not.toMatch(/^Bcc/m)
  expect(head).toContain('Date: Sun, 27 Dec 2026 10:00:00 +0000')
  expect(decode(body!.replaceAll('\r\n', ''))).toBe(MAIL.text)
  expect(body).not.toContain('.')
})

it('the test route does nothing until its recipient is set', async () => {
  const headers = { Origin: 'http://localhost' }
  const answer = await app.request('http://localhost/api/mail-test', { method: 'POST', headers }, env)
  expect(answer.status).toBe(503)
  expect(await answer.json()).toEqual({ error: 'mail_disabled' })
})
