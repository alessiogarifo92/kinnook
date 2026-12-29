import { createServer, type Server } from 'node:net'
import type { Connect, Plugin } from 'vite'

type Mail = { to: string; text: string }

/** Where the browser tests read the last email sent to `?to=`. It is a page of the Vite server, not of the Worker. */
export const MAILBOX = '/__mailbox'

const decode = (base64: string) => Buffer.from(base64, 'base64').toString('utf8')

/** As much SMTP as worker/mail.ts speaks. It accepts any login and keeps the emails in memory. */
export function createMailbox(received: (mail: Mail) => void): Server {
  return createServer((socket) => {
    let buffer = ''
    let to = ''
    let inMessage = false
    socket.setEncoding('utf8')
    // The Worker closes without waiting for the goodbye.
    socket.on('error', () => {})
    socket.write('220 local mailbox\r\n')

    function answer(line: string) {
      const command = line.split(/[ :]/)[0]!.toUpperCase()
      if (command === 'RCPT') to = /<(.+)>/.exec(line)?.[1] ?? ''
      if (command === 'DATA') inMessage = true
      const replies: Record<string, string> = { EHLO: '250 AUTH PLAIN', AUTH: '235 ok', DATA: '354 go on', QUIT: '221 bye' }
      return replies[command] ?? '250 ok'
    }

    socket.on('data', (chunk) => {
      buffer += String(chunk)
      for (;;) {
        const end = inMessage ? '\r\n.\r\n' : '\r\n'
        const at = buffer.indexOf(end)
        if (at < 0) return
        const text = buffer.slice(0, at)
        buffer = buffer.slice(at + end.length)
        if (inMessage) {
          inMessage = false
          received({ to, text: decode(text.slice(text.indexOf('\r\n\r\n'))) })
          socket.write('250 kept\r\n')
        } else {
          socket.write(`${answer(text)}\r\n`)
        }
      }
    })
  })
}

/**
 * Receives the emails of the local Worker, instead of Gmail: prints them in the terminal and answers `/__mailbox`. Only in
 * the servers of Vite, for development and browser tests; nothing of it is in the build.
 */
export function mailbox(port: number): Plugin {
  const last = new Map<string, Mail>()

  function start(middlewares: Connect.Server, close: (stop: () => void) => void) {
    const server = createMailbox((mail) => {
      last.set(mail.to, mail)
      if (!process.env.E2E) console.log(`\nEmail to ${mail.to}\n${mail.text}`)
    })
    const listen = () => server.listen(port, '127.0.0.1')
    let timer: NodeJS.Timeout | undefined
    server.on('error', (error: NodeJS.ErrnoException) => {
      // When Vite restarts, as after a change of .dev.vars, the server before is still open for a moment.
      if (error.code === 'EADDRINUSE') timer = setTimeout(listen, 500)
      else console.error(`The local mailbox does not work: ${error.message}`)
    })
    listen()
    close(() => {
      clearTimeout(timer)
      server.close()
    })
    middlewares.use(MAILBOX, (req, res) => {
      const mail = last.get(new URL(req.url ?? '', 'http://localhost').searchParams.get('to') ?? '')
      res.statusCode = mail ? 200 : 404
      res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      res.end(mail?.text ?? '')
    })
  }

  return {
    name: 'kinnook:mailbox',
    // Before the Worker, which would answer with the app.
    enforce: 'pre',
    configureServer: ({ middlewares, httpServer }) => start(middlewares, (stop) => void httpServer?.on('close', stop)),
    configurePreviewServer: ({ middlewares, httpServer }) => start(middlewares, (stop) => void httpServer.on('close', stop)),
  }
}
