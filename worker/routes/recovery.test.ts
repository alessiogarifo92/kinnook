import { expect, it } from 'vitest'
import { call, createMember, createTwoFamilies } from '../test/families.ts'

const setupSecret = 'test-setup-secret'
const post = (path: string, body: object) => call(path, { method: 'POST', body })
type Recovery = { families: { id: string; name: string; members: { id: string; name: string }[] }[] }

it('gives a link to a locked-out member against the setup secret', async () => {
  const { ours } = await createTwoFamilies()
  const luca = await createMember(ours.familyId, 'Luca')
  const anna = await createMember(ours.familyId, 'Anna')
  await ours.call(`/members/${anna.memberId}`, { method: 'DELETE' })
  await ours.call('/logout', { method: 'POST' })

  const { families } = await (await post('/recovery', { setupSecret })).json<Recovery>()
  expect(families.find((family) => family.id === ours.familyId)).toEqual({
    id: ours.familyId,
    name: 'Rossi',
    members: [
      { id: ours.memberId, name: 'Marta', color: '#B03A2E' },
      { id: luca.memberId, name: 'Luca', color: '#B03A2E' },
    ],
  })

  const res = await post('/recovery/link', { setupSecret, familyId: ours.familyId, memberId: ours.memberId })
  expect(res.status).toBe(201)
  const { token } = await res.json<{ token: string }>()
  expect(await (await post('/join', { token })).json()).toMatchObject({ member: { id: ours.memberId } })
})

it('refuses a wrong secret and a session alone', async () => {
  const { ours } = await createTwoFamilies()
  const body = { setupSecret: 'wrong', familyId: ours.familyId, memberId: ours.memberId }
  for (const path of ['/recovery', '/recovery/link']) {
    expect((await post(path, body)).status).toBe(403)
    expect((await ours.call(path, { method: 'POST', body })).status).toBe(403)
  }
})

it('finds a member only inside the given family', async () => {
  const { ours, theirs } = await createTwoFamilies()
  for (const memberId of [theirs.memberId, 'unknown', undefined]) {
    const res = await post('/recovery/link', { setupSecret, familyId: ours.familyId, memberId })
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'member_not_found' })
  }
})
