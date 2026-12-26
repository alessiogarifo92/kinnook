import { expect, it } from 'vitest'
import { inviteLink, readInviteToken } from './invite.ts'

const token = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE'

it('puts the token in the fragment', () => {
  expect(inviteLink(token)).toBe(`${window.location.origin}/entra#${token}`)
})

it.each([
  ['the link', inviteLink(token)],
  ['the code', token],
  ['a code with spaces around', `  ${token}\n`],
  ['a fragment', `#${token}`],
  ['a whole message', `Entra nella nostra famiglia: ${inviteLink(token)} a dopo`],
])('reads the token from %s', (_, text) => {
  expect(readInviteToken(text)).toBe(token)
})

it.each(['', 'ciao', 'https://kinnook.test/entra', token.slice(1), `${token}x`])('finds no token in "%s"', (text) => {
  expect(readInviteToken(text)).toBeNull()
})
