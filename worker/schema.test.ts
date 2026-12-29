import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'

const NOW = '2026-01-01T00:00:00Z'

type Row = Record<string, string | number | null>

function insert(table: string, row: Row) {
  const columns = Object.keys(row)
  return env.DB.prepare(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
  )
    .bind(...Object.values(row))
    .run()
}

const event: Row = { family_id: 'f1', id: 'e1', title: 'Dentist', date: '2026-01-10', time: '17:00', end_date: '2026-01-10' }
const expense: Row = {
  family_id: 'f1',
  id: 'x1',
  title: 'Groceries',
  amount_cents: 1000,
  paid_by: 'm1',
  date: '2026-01-10',
  kind: 'expense',
}

// Two families, one member each: f1/m1 and f2/m2.
beforeEach(async () => {
  const tables = [
    'ingredients', 'recipes', 'expense_shares', 'expenses', 'event_exceptions', 'event_members', 'events',
    'items', 'invites', 'sessions', 'recovery_emails', 'members', 'families',
  ]
  await env.DB.batch(tables.map((table) => env.DB.prepare(`DELETE FROM ${table}`)))
  for (const n of [1, 2]) {
    await insert('families', { id: `f${n}`, name: `Family ${n}` })
    await insert('members', { family_id: `f${n}`, id: `m${n}`, name: `Member ${n}`, color: '#2456A6' })
  }
})

it('creates every table of the data model', async () => {
  const { results } = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations' ORDER BY name",
  ).all<{ name: string }>()
  expect(results.map((r) => r.name)).toEqual([
    'email_codes', 'event_exceptions', 'event_members', 'events', 'expense_shares', 'expenses', 'families', 'ingredients',
    'invites', 'items', 'members', 'rate_limits', 'recipes', 'recovery_emails', 'sessions',
  ])
})

it('fills the family defaults', async () => {
  const family = await env.DB.prepare("SELECT currency, timezone FROM families WHERE id = 'f1'").first()
  expect(family).toEqual({ currency: 'EUR', timezone: 'Europe/Rome' })
})

describe('family isolation', () => {
  // Every row belongs to f1 but points to a parent of f2.
  const crossFamilyRows: [string, Row][] = [
    ['sessions', { token_hash: 't', family_id: 'f1', member_id: 'm2', last_seen_at: NOW, expires_at: NOW }],
    ['invites', { token_hash: 't', family_id: 'f1', member_id: 'm2', expires_at: NOW }],
    ['invites', { token_hash: 't', family_id: 'f1', created_by: 'm2', expires_at: NOW }],
    ['recovery_emails', { family_id: 'f1', member_id: 'm2', email_hash: 'h' }],
    ['items', { family_id: 'f1', id: 'i1', name: 'Milk', added_by: 'm2', updated_at: NOW }],
    ['event_members', { family_id: 'f1', event_id: 'e1', member_id: 'm2' }],
    ['event_members', { family_id: 'f1', event_id: 'e2', member_id: 'm1' }],
    ['event_exceptions', { family_id: 'f1', event_id: 'e2', date: '2026-01-10' }],
    ['expenses', { ...expense, id: 'x3', paid_by: 'm2' }],
    ['expense_shares', { family_id: 'f1', expense_id: 'x1', member_id: 'm2', cents: 1 }],
    ['expense_shares', { family_id: 'f1', expense_id: 'x2', member_id: 'm1', cents: 1 }],
    ['recipes', { family_id: 'f1', id: 'r3', title: 'Pasta', created_by: 'm2' }],
    ['ingredients', { family_id: 'f1', recipe_id: 'r2', position: 0, name: 'Salt' }],
  ]

  beforeEach(async () => {
    for (const n of [1, 2]) {
      await insert('events', { ...event, family_id: `f${n}`, id: `e${n}` })
      await insert('expenses', { ...expense, family_id: `f${n}`, id: `x${n}`, paid_by: `m${n}` })
      await insert('recipes', { family_id: `f${n}`, id: `r${n}`, title: 'Soup', created_by: `m${n}` })
    }
  })

  it.each(crossFamilyRows)('%s rejects a parent of another family: %o', async (table, row) => {
    await expect(insert(table, row)).rejects.toThrow(/FOREIGN KEY/)
  })

  it.each(crossFamilyRows)('%s accepts the same row inside one family: %o', async (table, row) => {
    const own = Object.fromEntries(
      Object.entries(row).map(([k, v]) => [k, typeof v === 'string' ? v.replace(/^([mexr])2$/, '$11') : v]),
    )
    await insert(table, own)
  })

  it('rejects an invite for a family that does not exist', async () => {
    await expect(insert('invites', { token_hash: 't', family_id: 'f9', expires_at: NOW })).rejects.toThrow(/FOREIGN KEY/)
  })

  it('lets two families use the same client-generated item id', async () => {
    await insert('items', { family_id: 'f1', id: 'same', name: 'Milk', added_by: 'm1', updated_at: NOW })
    await insert('items', { family_id: 'f2', id: 'same', name: 'Bread', added_by: 'm2', updated_at: NOW })
    await expect(
      insert('items', { family_id: 'f1', id: 'same', name: 'Eggs', added_by: 'm1', updated_at: NOW }),
    ).rejects.toThrow(/UNIQUE/)
  })
})

describe('events', () => {
  it.each<[string, Row]>([
    ['timed, open-ended', {}],
    ['timed, across midnight', { time: '22:00', end_date: '2026-01-11', end_time: '01:00' }],
    ['all day, several days', { all_day: 1, time: null, end_date: '2026-01-12' }],
    ['repeating', { repeat: 'monthly', repeat_until: '2026-12-31', place: 'Studio' }],
  ])('accepts %s', async (_, change) => {
    await insert('events', { ...event, ...change })
  })

  it.each<[string, Row]>([
    ['a timed event without a time', { time: null }],
    ['an all-day event with a time', { all_day: 1 }],
    ['a date that does not exist', { date: '2026-02-30', end_date: '2026-03-30' }],
    ['a time that is not HH:MM', { time: '9:30' }],
    ['an end date before the start', { end_date: '2026-01-09' }],
    ['an end time before the start on the same day', { end_time: '16:00' }],
    ['an unknown repeat', { repeat: 'hourly' }],
    ['repeat_until without repeat', { repeat_until: '2026-12-31' }],
  ])('rejects %s', async (_, change) => {
    await expect(insert('events', { ...event, ...change })).rejects.toThrow(/CHECK/)
  })

  it('removes members and exceptions together with the event', async () => {
    await insert('events', event)
    await insert('event_members', { family_id: 'f1', event_id: 'e1', member_id: 'm1' })
    await insert('event_exceptions', { family_id: 'f1', event_id: 'e1', date: '2026-01-10' })
    await env.DB.prepare("DELETE FROM events WHERE family_id = 'f1' AND id = 'e1'").run()
    const left = await env.DB.prepare(
      'SELECT (SELECT count(*) FROM event_members) + (SELECT count(*) FROM event_exceptions) AS n',
    ).first('n')
    expect(left).toBe(0)
  })
})

describe('expenses', () => {
  it.each<[string, Row]>([
    ['a fraction of a cent', { amount_cents: 10.5 }],
    ['a zero amount', { amount_cents: 0 }],
    ['an unknown kind', { kind: 'gift' }],
  ])('rejects %s', async (_, change) => {
    await expect(insert('expenses', { ...expense, ...change })).rejects.toThrow()
  })
})

it('keeps where a calendar link comes from', async () => {
  const lineage = env.DB.prepare("SELECT ics_token_lineage FROM members WHERE id = 'm1'")
  expect(await lineage.first('ics_token_lineage')).toBe('[]')
  await expect(env.DB.prepare("UPDATE members SET ics_token_lineage = 'm2' WHERE id = 'm1'").run()).rejects.toThrow(/CHECK/)
})

it('reads the active items of a family through an index', async () => {
  const { results } = await env.DB.prepare(
    "EXPLAIN QUERY PLAN SELECT * FROM items WHERE family_id = 'f1' AND deleted_at IS NULL AND done_at IS NULL",
  ).all<{ detail: string }>()
  expect(results.map((r) => r.detail).join()).toContain('items_active')
})
