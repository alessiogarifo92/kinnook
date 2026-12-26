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
/** Creates the calendar link of the member of this device, in place of the one they had. */
async function calendarLink(by: TestMember) {
  const res = await by.call('/calendar-link', { method: 'POST' })
  expect(res.status).toBe(201)
  return (await res.json<{ token: string }>()).token
}
const feedStatus = async (token: string) => (await call(`/ics/${token}`)).status
const hasLink = async (member: TestMember) => (await (await member.call('/calendar-link')).json<{ active: boolean }>()).active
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

  it('turns off their calendar link, and the one they created as somebody else', async () => {
    const { marta, luca } = await martaAndLuca()
    const hidden = await redeem(await invite(luca, marta.memberId))
    const links = [await calendarLink(luca), await calendarLink(hidden)]
    await remove(marta, luca)
    for (const link of links) expect(await feedStatus(link)).toBe(404)
    // Marta is told that there is no link any more, and can create it again.
    expect(await hasLink(marta)).toBe(false)
    expect(await feedStatus(await calendarLink(marta))).toBe(200)
  })

  it('turns off the calendar links created through a guest or a chain of re-joins', async () => {
    const { marta, luca } = await martaAndLuca()
    const anna = await createMember(marta.familyId, 'Anna')
    const guest = await redeem(await invite(luca))
    const asMarta = await redeem(await invite(guest, marta.memberId))
    const asAnna = await redeem(await invite(asMarta, anna.memberId))
    const links = [await calendarLink(asMarta), await calendarLink(asAnna)]
    // The session that created the link may be over by then.
    await asAnna.call('/logout', { method: 'POST' })
    await remove(marta, luca)
    for (const link of links) expect(await feedStatus(link)).toBe(404)
  })

  it('leaves the other calendar links on: of who they invited, of the others, of another family', async () => {
    const { ours, theirs } = await createTwoFamilies()
    const luca = await createMember(ours.familyId, 'Luca')
    // Marta's own link takes the place of the one Luca had created in her name.
    await calendarLink(await redeem(await invite(luca, ours.memberId)))
    const links = [await calendarLink(await redeem(await invite(luca))), await calendarLink(ours), await calendarLink(theirs)]
    await remove(ours, luca)
    for (const link of links) expect(await feedStatus(link)).toBe(200)
  })

  it('cancels nothing when it is refused', async () => {
    const { marta, luca } = await martaAndLuca()
    await remove(marta, luca)
    const token = await invite(marta)
    // Not even a link that still names him.
    const link = await calendarLink(marta)
    await env.DB.prepare('UPDATE members SET ics_token_lineage = ? WHERE id = ?').bind(JSON.stringify([luca.memberId]), marta.memberId).run()
    expect((await marta.call(`/members/${luca.memberId}`, { method: 'DELETE' })).status).toBe(404)
    expect(await joinStatus(token)).toBe(200)
    expect(await feedStatus(link)).toBe(200)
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

  it('turns off the calendar links they had created, as the member or as somebody else', async () => {
    const { ours, theirs } = await createTwoFamilies()
    const luca = await createMember(ours.familyId, 'Luca')
    const anna = await createMember(ours.familyId, 'Anna')
    const off = [await calendarLink(ours), await calendarLink(await redeem(await invite(ours, luca.memberId)))]
    const on = [await calendarLink(anna), await calendarLink(theirs)]
    const back = await redeem(await invite(luca, ours.memberId), { logOutOthers: true })
    for (const link of off) expect(await feedStatus(link)).toBe(404)
    for (const link of on) expect(await feedStatus(link)).toBe(200)
    expect(await hasLink(back)).toBe(false)
  })

  it('leaves the calendar links on when it is not asked, or asked by a new person', async () => {
    const { marta, luca } = await martaAndLuca()
    const links = [await calendarLink(marta), await calendarLink(await redeem(await invite(marta, luca.memberId)))]
    await redeem(await invite(marta, marta.memberId))
    await redeem(await invite(marta), { logOutOthers: true })
    for (const link of links) expect(await feedStatus(link)).toBe(200)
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
  /** The database as `by` sees it when `meanwhile` happens between the session check and the statement that starts with `first`. */
  const interrupted = (first: string, meanwhile: () => Promise<void>) =>
    new Proxy(env.DB, {
      get(db, key: keyof D1Database) {
        if (key !== 'prepare') return db[key].bind(db)
        return (sql: string) => {
          const statement = db.prepare(sql)
          if (!sql.startsWith(first)) return statement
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
      { ...env, DB: interrupted('INSERT INTO invites', () => remove(marta, luca)) },
    )
    expect(res.status).toBe(401)
    const left = env.DB.prepare('SELECT count(*) AS n FROM invites WHERE family_id = ?').bind(marta.familyId)
    expect(await left.first('n')).toBe(0)
  })

  it('cannot create a calendar link as somebody else', async () => {
    const { marta, luca } = await martaAndLuca()
    const hidden = await redeem(await invite(luca, marta.memberId))
    const res = await app.request(
      `${ORIGIN}/api/calendar-link`,
      { method: 'POST', headers: { Origin: ORIGIN, Cookie: hidden.cookie } },
      { ...env, DB: interrupted('UPDATE members SET ics_token_hash', () => remove(marta, luca)) },
    )
    expect(res.status).toBe(401)
    expect(await hasLink(marta)).toBe(false)
  })
})
