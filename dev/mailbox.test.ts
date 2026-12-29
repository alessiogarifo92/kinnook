import { once } from 'node:events'
import { connect, type AddressInfo } from 'node:net'
import { expect, it } from 'vitest'
import { createMailbox } from './mailbox.ts'

it('keeps the email that a client hands over, whatever the pieces it arrives in', async () => {
  const received: { to: string; text: string }[] = []
  const server = createMailbox((mail) => received.push(mail))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const client = connect((server.address() as AddressInfo).port, '127.0.0.1').setEncoding('utf8')
  const reply = async () => String((await once(client, 'data'))[0]).slice(0, 3)
  const send = (line: string) => (client.write(line), reply())

  expect(await reply()).toBe('220')
  expect(await send('EHLO kinnook\r\n')).toBe('250')
  expect(await send('AUTH PLAIN AAAA\r\n')).toBe('235')
  expect(await send('MAIL FROM:<kinnook@localhost>\r\n')).toBe('250')
  expect(await send('RCPT TO:<marta@example.com>\r\n')).toBe('250')
  expect(await send('DATA\r\n')).toBe('354')
  client.write(`Subject: x\r\n\r\n${Buffer.from('Il codice è 482 913').toString('base64')}\r\n`)
  expect(await send('.\r\n')).toBe('250')
  expect(received).toEqual([{ to: 'marta@example.com', text: 'Il codice è 482 913' }])
  client.destroy()
  server.close()
})
