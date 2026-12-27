import { Hono } from 'hono'
import { apiError } from '../lib/errors.ts'
import { MailError, sendMail, type MailSecrets } from '../mail.ts'
import { allowAttempt } from '../rate-limit.ts'

/**
 * Temporary, for the first step of #9: does Gmail accept an email from a deployed Worker? It writes only to
 * MAIL_TEST_TO, a secret, so nobody can use it to write to others. Remove it when the answer is known.
 */
export const mailTest = new Hono<{ Bindings: Env & MailSecrets & { MAIL_TEST_TO?: string } }>()

mailTest.post('/', async (c) => {
  const to = c.env.MAIL_TEST_TO?.trim()
  if (!to) throw apiError(503, 'mail_disabled')
  // One count for everybody: the emails all go to the same person.
  if (!(await allowAttempt(c.env, 'mailTest', 'everybody', Date.now()))) throw apiError(429, 'too_many_attempts')
  const started = Date.now()
  try {
    await sendMail(c.env, {
      to,
      subject: '482 913 è il codice di prova di Kinnook',
      text: 'Ciao,\n\nquesta è una prova di invio di Kinnook. Il codice 482 913 non serve a nulla.\n',
    })
  } catch (error) {
    if (!(error instanceof MailError)) throw error
    console.error(error.message)
    return c.json({ error: 'mail_failed', stage: error.stage, code: error.code }, 502)
  }
  return c.json({ sent: true, ms: Date.now() - started })
})
