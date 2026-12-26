import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import app from './index.ts'
import { call, createFamily, createMember, createTwoFamilies, ORIGIN, type TestMember } from './test/families.ts'

// A removed member or a stolen phone must not keep a way in through the links it made before.

async function invite(by: TestMember, memberId?: string) {
  const res = await by.call('/invites', { method: 'POST', body: { memberId } })
  expect(res.status).toBe(201)
  return (await res.json<{ token: string }>()).token
}

/** Redeems a link on a new device. */
async function redeem(token: string, body: object = {}): Promise<TestMember> {
  const res = await call('/join', { method: 'POST', body: { token, name: 'Nuovo', ...body } })
  expect(res.status).toBe(200)
  const { family, member } = await res.json<{ family: { id: string }; member: { id: string; name: string } }>()
  const cookie = res.headers.get('Set-Cookie')!.split(';')[0]!
  return {
    familyId: family.id,
    memberId: member.id,
    name: member.name,
    cookie,
    call: (path, init = {}) => call(path, { ...init, headers: { Cookie: cookie, ...init.headers } }),
  }
}
const remove = async (by: TestMember, member: TestMember) =>
  expect((await by.call(`/members/${member.memberId}`, { method: 'DELETE' })).status).toBe(204)
const meStatus = async (device: TestMember) => (await device.call('/me')).status
const joinStatus = async (token: string) => (await call('/join', { method: 'POST', body: { token, name: 'X' } })).status

async function martaAndLuca() {
  const marta = await createFamily('Rossi', 'Marta')
  return { marta, luca: await createMember(marta.familyId, 'Luca') }
}

describe('removing a member', () => {
  it('ends the session they opened as somebody else', async () => {
    const { marta, luca } = await martaAndLuca()
    const hidden = await redeem(await invite(luca, marta.memberId))
    expect(hidden.memberId).toBe(marta.memberId)
    await remove(marta, luca)
    expect(await meStatus(hidden)).toBe(401)
    expect(await meStatus(marta)).toBe(200)
  })

  it('follows the chain through self re-joins, other members and new people', async () => {
    const { marta, luca } = await martaAndLuca()
    const anna = await createMember(marta.familyId, 'Anna')
    const hidden = await redeem(await invite(luca, marta.memberId))
    const again = await redeem(await invite(hidden, marta.memberId))
    const asAnna = await redeem(await invite(again, anna.memberId))
    const newcomer = await redeem(await invite(hidden))
    await remove(marta, luca)
    for (const device of [hidden, again, asAnna, newcomer]) expect(await meStatus(device)).toBe(401)
    for (const device of [marta, anna]) expect(await meStatus(device)).toBe(200)
  })

  it('leaves alone who joined from their invite as a new person, and the re-joins they had no part in', async () => {
    const { marta, luca } = await martaAndLuca()
    const newcomer = await redeem(await invite(luca))
    const martaTablet = await redeem(await invite(marta, marta.memberId))
    await remove(marta, luca)
    for (const device of [newcomer, martaTablet]) expect(await meStatus(device)).toBe(200)
  })

  it('ends the session that removes too, when it came from a link of the removed member', async () => {
    const { marta, luca } = await martaAndLuca()
    const hidden = await redeem(await invite(luca, marta.memberId))
    await remove(hidden, luca)
    expect(await meStatus(hidden)).toBe(401)
    expect(await meStatus(marta)).toBe(200)
  })

  it('ends the sessions they opened as somebody else through a guest', async () => {
    const { marta, luca } = await martaAndLuca()
    const guest = await redeem(await invite(luca))
    const hidden = await redeem(await invite(guest, marta.memberId))
    // Removing the guest does not wash the session: it names the guest.
    await remove(hidden, guest)
    expect(await meStatus(hidden)).toBe(401)

    const other = await redeem(await invite(luca))
    const hiddenAgain = await redeem(await invite(other, marta.memberId))
    await remove(marta, luca)
    expect(await meStatus(hiddenAgain)).toBe(401)
    expect(await meStatus(other)).toBe(200)
  })

  it('is not fooled by a guest of a guest, or by a guest on a second device', async () => {
    const { marta, luca } = await martaAndLuca()
    const guest = await redeem(await invite(luca))
    const guestTablet = await redeem(await invite(guest, guest.memberId))
    const guestOfGuest = await redeem(await invite(guestTablet))
    const hidden = [
      await redeem(await invite(guestTablet, marta.memberId)),
      await redeem(await invite(guestOfGuest, marta.memberId)),
    ]
    await remove(marta, luca)
    for (const device of hidden) expect(await meStatus(device)).toBe(401)
    for (const device of [marta, guest, guestTablet, guestOfGuest]) expect(await meStatus(device)).toBe(200)
  })

  it('cancels every unused invite of the family, and of no other', async () => {
    const { ours, theirs } = await createTwoFamilies()
    const luca = await createMember(ours.familyId, 'Luca')
    const cancelled = [await invite(luca), await invite(ours), await invite(ours, ours.memberId)]
    const kept = await invite(theirs)
    await remove(ours, luca)
    for (const token of cancelled) expect(await joinStatus(token)).toBe(404)
    expect(await joinStatus(kept)).toBe(200)
  })

  it('cancels nothing when it is refused', async () => {
    const { marta, luca } = await martaAndLuca()
    await remove(marta, luca)
    const token = await invite(marta)
    expect((await marta.call(`/members/${luca.memberId}`, { method: 'DELETE' })).status).toBe(404)
    expect(await joinStatus(token)).toBe(200)
  })
})

describe('logging out the other devices', () => {
  it('cancels the links they had prepared, and no other family is touched', async () => {
    const { ours, theirs } = await createTwoFamilies()
    const luca = await createMember(ours.familyId, 'Luca')
    const prepared = [await invite(ours, ours.memberId), await invite(ours)]
    const kept = await invite(theirs)
    const back = await redeem(await invite(luca, ours.memberId), { logOutOthers: true })
    expect(await meStatus(ours)).toBe(401)
    expect(await meStatus(back)).toBe(200)
    for (const token of prepared) expect(await joinStatus(token)).toBe(404)
    expect(await joinStatus(kept)).toBe(200)
  })

  it('ends the sessions they opened as somebody else, and keeps the new one', async () => {
    const { ours, theirs } = await createTwoFamilies()
    const luca = await createMember(ours.familyId, 'Luca')
    const hidden = await redeem(await invite(ours, luca.memberId))
    const again = await redeem(await invite(hidden, luca.memberId))
    // This link comes from a session that has Marta in its lineage, so the new session has her too.
    const back = await redeem(await invite(again, ours.memberId), { logOutOthers: true })
    for (const device of [ours, hidden, again]) expect(await meStatus(device)).toBe(401)
    for (const device of [back, luca, theirs]) expect(await meStatus(device)).toBe(200)
  })

  it('ends the sessions they opened as somebody else through a guest', async () => {
    const { marta, luca } = await martaAndLuca()
    const guest = await redeem(await invite(marta))
    const hidden = await redeem(await invite(guest, luca.memberId))
    const back = await redeem(await invite(luca, marta.memberId), { logOutOthers: true })
    for (const device of [marta, hidden]) expect(await meStatus(device)).toBe(401)
    for (const device of [back, luca, guest]) expect(await meStatus(device)).toBe(200)
  })

  it('leaves those sessions alone when it is not asked', async () => {
    const { marta, luca } = await martaAndLuca()
    const lucaBack = await redeem(await invite(marta, luca.memberId))
    await redeem(await invite(luca, marta.memberId))
    expect(await meStatus(lucaBack)).toBe(200)
  })

  it('does nothing to the family when it is not asked, or asked by a new person', async () => {
    const { marta } = await martaAndLuca()
    const pending = await invite(marta)
    await redeem(await invite(marta, marta.memberId))
    await redeem(await invite(marta), { logOutOthers: true })
    expect(await meStatus(marta)).toBe(200)
    expect(await joinStatus(pending)).toBe(200)
  })
})

describe('a member removed while their request runs', () => {
  /** The database as `by` sees it when `meanwhile` happens between the session check and the first insert. */
  const interrupted = (meanwhile: () => Promise<void>) =>
    new Proxy(env.DB, {
      get(db, key: keyof D1Database) {
        if (key !== 'prepare') return db[key].bind(db)
        return (sql: string) => {
          const statement = db.prepare(sql)
          if (!sql.startsWith('INSERT INTO invites')) return statement
          return {
            bind: (...values: unknown[]) => ({
              run: async () => {
                await meanwhile()
                return statement.bind(...values).run()
              },
            }),
          }
        }
      },
    })

  it.each(['a new person', 'a member'])('cannot create an invite for %s', async (target) => {
    const { marta, luca } = await martaAndLuca()
    const body = JSON.stringify(target === 'a member' ? { memberId: marta.memberId } : {})
    const res = await app.request(
      `${ORIGIN}/api/invites`,
      { method: 'POST', body, headers: { Origin: ORIGIN, Cookie: luca.cookie } },
      { ...env, DB: interrupted(() => remove(marta, luca)) },
    )
    expect(res.status).toBe(401)
    const left = env.DB.prepare('SELECT count(*) AS n FROM invites WHERE family_id = ?').bind(marta.familyId)
    expect(await left.first('n')).toBe(0)
  })
})
