import { createScheduledController } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { restore, revokeAccess, type Database } from '../scripts/restore.ts'
import { backUp, KEPT_BACKUPS } from './backup.ts'
import { BACKUP_TABLES, EXCLUDED_TABLES, type Backup } from './lib/backup-format.ts'
import worker from './main.ts'
import { call, signIn, type TestMember } from './test/families.ts'

const NIGHT = new Date('2026-12-26T02:17:00Z')
const KEY = 'backup-2026-12-26.json'

/** Quotes, line breaks, SQL and characters of every length: what a naive restore would break on. */
const TRICKY = `L'olio "extra"; -- BEGIN TRANSACTION; COMMIT;\n\t\\ però € 🍝 \u0000 fine`

const database: Database = {
  query: async (statements) =>
    (await env.DB.batch<Record<string, unknown>>(statements.map((sql) => env.DB.prepare(sql)))).map(({ results }) => results),
  load: async (statements) => {
    await env.DB.batch(statements.map((sql) => env.DB.prepare(sql)))
  },
}

const count = (table: string) => env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first<number>('n')
const wipe = () =>
  env.DB.batch(
    ['rate_limits', 'email_codes', 'invites', 'sessions', ...BACKUP_TABLES.toReversed()].map((table) => env.DB.prepare(`DELETE FROM ${table}`)),
  )
const savedText = async (key = KEY) => (await env.BACKUPS.get(key))!
const saved = async (key = KEY) => JSON.parse(await savedText(key)) as Backup
const keys = async () => (await env.BACKUPS.list()).keys.map(({ name }) => name)

/** Members whose ids sort the other way round from their arrival. */
async function createRossi() {
  await env.DB.prepare("INSERT INTO families (id, name) VALUES ('f1', 'Rossi')").run()
  const people: TestMember[] = []
  for (const [memberId, name] of [['z', 'Marta'], ['m', 'Luca'], ['a', 'Anna']] as const) {
    await env.DB.prepare("INSERT INTO members (family_id, id, name, color) VALUES ('f1', ?, ?, '#B03A2E')").bind(memberId, name).run()
    people.push(await signIn({ familyId: 'f1', memberId, name }))
  }
  return people as [TestMember, TestMember, TestMember]
}

async function send(by: TestMember, path: string, body?: unknown, method = 'POST') {
  const res = await by.call(path, { method, body })
  expect(res.ok, `${method} ${path}: ${res.status}`).toBe(true)
  return res
}

const addExpense = (by: TestMember, id: string, title: string) =>
  send(by, '/expenses', {
    id, title, amountCents: 1000, category: 'groceries', paidBy: by.memberId, date: '2026-12-20',
    shares: [{ memberId: 'z', cents: 334 }, { memberId: 'm', cents: 333 }, { memberId: 'a', cents: 333 }],
  })

/** Something in every table, with ids that do not follow the order of arrival. */
async function fillFamily([marta, luca]: [TestMember, TestMember, TestMember]) {
  for (const id of ['i9', 'i5', 'i1']) {
    await send(marta, '/items', { id, name: `Pane ${id}`, qty: null, aisle: null, at: new Date().toISOString() })
  }
  await env.DB.prepare("DELETE FROM items WHERE id = 'i5'").run()
  await env.DB.prepare("INSERT INTO recovery_emails (family_id, member_id, email_hash) VALUES ('f1', 'z', 'hash of an email')").run()
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO events (family_id, id, title, date, time, end_date, repeat) VALUES ('f1', 'e1', ?, '2026-12-01', '17:00', '2026-12-01', 'weekly')`,
    ).bind(TRICKY),
    env.DB.prepare("INSERT INTO event_members (family_id, event_id, member_id) VALUES ('f1', 'e1', 'z'), ('f1', 'e1', 'a')"),
    env.DB.prepare("INSERT INTO event_exceptions (family_id, event_id, date) VALUES ('f1', 'e1', '2026-12-08')"),
  ])
  for (const id of ['x9', 'x5', 'x1']) await addExpense(marta, id, `Spesa ${id}`)
  await addExpense(luca, 'x3', 'Annullata')
  await send(luca, '/expenses/x3', undefined, 'DELETE')
  for (const id of ['r9', 'r1']) {
    await send(marta, '/recipes', { id, title: `Zuppa ${id}`, servings: 4, steps: '', ingredients: [{ name: 'Sale', qty: null }, { name: 'Acqua', qty: '1 l' }] })
  }
  await env.DB.prepare("UPDATE recipes SET steps = ? WHERE id = 'r9'").bind(TRICKY).run()
}

/** What a member sees in every section. */
async function screens(by: TestMember) {
  const paths = ['/me', '/items', '/events?from=2026-12-01&to=2026-12-31', '/expenses', '/balances', '/recipes', '/recipes/r9']
  return Promise.all(paths.map(async (path) => [path, await (await send(by, path, undefined, 'GET')).json()]))
}

let logs: string[]

beforeEach(async () => {
  await wipe()
  for (const key of await keys()) await env.BACKUPS.delete(key)
  logs = []
  for (const level of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...line) => void logs.push(line.join(' ')))
  }
})
afterEach(() => vi.restoreAllMocks())

describe('what is copied', () => {
  it('is decided for every table: a new one goes in BACKUP_TABLES or in EXCLUDED_TABLES', async () => {
    const { results } = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations'",
    ).all<{ name: string }>()
    expect([...BACKUP_TABLES, ...EXCLUDED_TABLES].sort()).toEqual(results.map(({ name }) => name).sort())
  })

  it('has every row and column, except what gives access', async () => {
    await fillFamily(await createRossi())
    await env.DB.prepare("UPDATE members SET ics_token_hash = 'calendar-secret' WHERE id = 'z'").run()
    await backUp(env, NIGHT)
    const { format, migration, tables } = await saved()

    expect(format).toBe(1)
    expect(migration).toBe(env.TEST_MIGRATIONS.at(-1)!.name)
    expect(Object.keys(tables)).toEqual(BACKUP_TABLES)
    for (const table of BACKUP_TABLES) {
      expect(tables[table]!.rows.length, table).toBeGreaterThan(0)
      expect(tables[table]!.rows.length, table).toBe(await count(table))
    }
    expect(tables.members!.columns).toEqual(['rowid', 'family_id', 'id', 'name', 'color', 'removed_at'])
    expect(await savedText()).not.toContain('calendar-secret')
    // A new column that holds a credential has to be added to EXCLUDED_COLUMNS. The hash of an email opens nothing by itself.
    const columns = Object.values(tables).flatMap(({ columns }) => columns)
    expect(columns.filter((column) => /token|secret|hash|lineage/.test(column))).toEqual(['email_hash'])
  })

  it('names the last migration, also when an earlier one was applied after it', async () => {
    await createRossi()
    await env.DB.prepare("INSERT INTO d1_migrations (name) VALUES ('0000_late.sql')").run()
    try {
      await backUp(env, NIGHT)
      expect((await saved()).migration).toBe(env.TEST_MIGRATIONS.at(-1)!.name)
    } finally {
      await env.DB.prepare("DELETE FROM d1_migrations WHERE name = '0000_late.sql'").run()
    }
  })

  it('includes a column added by a later migration', async () => {
    await createRossi()
    await env.DB.prepare('ALTER TABLE items ADD COLUMN later_column INTEGER NOT NULL DEFAULT 7').run()
    try {
      await env.DB.prepare(
        "INSERT INTO items (family_id, id, name, added_by, updated_at, later_column) VALUES ('f1', 'i1', 'Pane', 'z', '2026', 8)",
      ).run()
      await backUp(env, NIGHT)
      expect((await saved()).tables.items!.columns).toContain('later_column')
      const text = await savedText()
      await wipe()
      await restore(text, database)
      expect(await env.DB.prepare('SELECT later_column FROM items').first('later_column')).toBe(8)
    } finally {
      await env.DB.prepare('ALTER TABLE items DROP COLUMN later_column').run()
    }
  })

  it('is complete also when a table is too large for one string of D1', async () => {
    await createRossi()
    await env.DB.prepare(
      `INSERT INTO recipes (family_id, id, title, steps, created_by)
       SELECT 'f1', 'r' || value, 'Zuppa', printf('%.*c', 5000, 'è'), 'z' FROM json_each(?)`,
    )
      .bind(JSON.stringify(Array.from({ length: 600 }, (_, n) => 1000 - n)))
      .run()
    await backUp(env, NIGHT)
    const { rows } = (await saved()).tables.recipes!
    expect(rows.map(([, , id]) => id)).toEqual(Array.from({ length: 600 }, (_, n) => `r${1000 - n}`))
  })
})

describe('the scheduled job', () => {
  const run = (bindings: Env = env) => worker.scheduled(createScheduledController({ scheduledTime: NIGHT, cron: '17 2 * * *' }), bindings)
  const logged = () => logs.join('\n')

  it('saves one backup a day and logs its size, without personal data', async () => {
    await createRossi()
    await run()
    await run()
    expect(await keys()).toEqual([KEY])
    expect(logged()).toMatch(/^backup saved: backup-2026-12-26\.json, 4 rows, \d+ bytes$/m)
    expect(logged()).not.toMatch(/Rossi|Marta|f1/)
    // For `npm run backup:list`, which shows a backup that has shrunk.
    const { metadata } = await env.BACKUPS.getWithMetadata(KEY)
    expect(metadata).toEqual({ rows: 4, bytes: (await env.BACKUPS.get(KEY, 'arrayBuffer'))!.byteLength, migration: env.TEST_MIGRATIONS.at(-1)!.name })
  })

  it('keeps the latest ones and deletes the oldest', async () => {
    await createRossi()
    const days = Array.from({ length: KEPT_BACKUPS + 1 }, (_, n) => new Date(NIGHT.getTime() - (n + 1) * 86_400_000).toISOString().slice(0, 10))
    for (const day of days) await env.BACKUPS.put(`backup-${day}.json`, '{}')
    const others = ['backup-0-by-hand.json', 'backup-2020-01-01.json.old', 'something-else']
    for (const key of others) await env.BACKUPS.put(key, '')
    await run()
    expect(await keys()).toEqual([KEY, ...days.slice(0, KEPT_BACKUPS - 1).map((day) => `backup-${day}.json`), ...others].sort())
  })

  it('does not let an empty database push out the good backups', async () => {
    await env.BACKUPS.put('backup-2026-12-25.json', '{}')
    await run()
    expect(await keys()).toEqual(['backup-2026-12-25.json'])
    expect(logged()).toBe('backup skipped: there is no family')
  })

  it('fails visibly and keeps the old backups when the storage refuses the new one', async () => {
    await createRossi()
    await env.BACKUPS.put('backup-2026-01-01.json', '{}')
    const full = { put: () => Promise.reject(new Error('KV PUT failed: 413')) } as unknown as KVNamespace
    await expect(run({ ...env, BACKUPS: full })).rejects.toThrow('413')
    expect(logged()).toContain('backup failed: Error: KV PUT failed: 413')
    expect(await keys()).toEqual(['backup-2026-01-01.json'])
  })

  it.each(['list', 'delete'])('does not call the backup failed when the old ones cannot be deleted: %s', async (broken) => {
    await createRossi()
    for (let n = 1; n <= KEPT_BACKUPS; n++) await env.BACKUPS.put(`backup-2025-01-${String(n).padStart(2, '0')}.json`, '{}')
    const storage = {
      put: env.BACKUPS.put.bind(env.BACKUPS), list: env.BACKUPS.list.bind(env.BACKUPS), delete: env.BACKUPS.delete.bind(env.BACKUPS),
      [broken]: () => Promise.reject(new Error('KV limit')),
    } as unknown as KVNamespace
    await run({ ...env, BACKUPS: storage })
    expect(await keys()).toContain(KEY)
    expect(logged()).toMatch(/^backup saved: /m)
    expect(logged()).toContain('old backups not deleted: Error: KV limit')
    expect(logged()).not.toContain('backup failed')
  })

  it('fails visibly when the database cannot be read', async () => {
    const DB = { prepare: () => null, batch: () => Promise.reject(new Error('D1_ERROR: overloaded')) } as unknown as D1Database
    await expect(run({ ...env, DB })).rejects.toThrow('overloaded')
    expect(logged()).toContain('backup failed: Error: D1_ERROR: overloaded')
    expect(await keys()).toEqual([])
  })

  it('has no address: nothing on the API starts or serves it', async () => {
    await run()
    for (const path of ['/backup', '/backups', `/backups/${KEY}`]) expect((await call(path)).status).toBe(401)
    expect((await call('/scheduled', { method: 'POST' })).status).toBe(401)
  })
})

describe('restore', () => {
  /** Saves a full family, then empties the database. */
  async function loseEverything() {
    const people = await createRossi()
    await fillFamily(people)
    await send(people[0], '/invites', {})
    const before = await screens(people[0])
    await backUp(env, NIGHT)
    await wipe()
    return { before, people, text: await savedText() }
  }

  it('gives back every section as it was, in the same order', async () => {
    const { before, people, text } = await loseEverything()
    const rows = await restore(text, database)
    expect(rows.members).toBe(3)
    const marta = await signIn(people[0])
    expect(await screens(marta)).toEqual(before)

    const { transfers } = await (await marta.call('/balances')).json<{ transfers: unknown }>()
    expect(transfers).toEqual([{ from: 'm', to: 'z', cents: 999 }, { from: 'a', to: 'z', cents: 999 }])
    expect(await env.DB.prepare("SELECT steps FROM recipes WHERE id = 'r9'").first('steps')).toBe(TRICKY)
  })

  it('gives back the same backup, rowids included', async () => {
    const { text } = await loseEverything()
    await restore(text, database)
    await backUp(env, NIGHT)
    expect((await saved()).tables).toEqual((JSON.parse(text) as Backup).tables)
  })

  it('brings back no access: old devices and calendar links are out, the recovery link lets in', async () => {
    const { people, text } = await loseEverything()
    await restore(text, database)
    expect((await people[0].call('/me')).status).toBe(401)
    for (const table of EXCLUDED_TABLES.filter((table) => table !== 'rate_limits')) expect(await count(table)).toBe(0)
    expect(await env.DB.prepare('SELECT count(ics_token_hash) AS n FROM members').first('n')).toBe(0)

    const link = await call('/recovery/link', {
      method: 'POST', body: { recoverySecret: env.RECOVERY_SECRET, familyId: 'f1', memberId: 'z' },
    })
    expect(link.status).toBe(201)
  })

  it('ignores credentials even if a backup has them', async () => {
    const { text } = await loseEverything()
    const backup = JSON.parse(text) as Backup
    backup.tables.members!.columns.push('ics_token_hash')
    backup.tables.members!.rows.forEach((row, n) => row.push(`old-link-${n}`))
    await restore(JSON.stringify(backup), database)
    expect(await env.DB.prepare('SELECT count(ics_token_hash) AS n FROM members').first('n')).toBe(0)
  })

  it('refuses a database that already has data, and leaves it alone', async () => {
    const { text } = await loseEverything()
    await env.DB.prepare("INSERT INTO families (id, name) VALUES ('f2', 'Bianchi')").run()
    await expect(restore(text, database)).rejects.toThrow('not empty')
    expect(await count('families')).toBe(1)
    expect(await count('members')).toBe(0)
  })

  it('writes nothing when a row is refused', async () => {
    const { text } = await loseEverything()
    const backup = JSON.parse(text) as Backup
    backup.tables.expense_shares!.rows[0]![2] = 'nobody'
    await expect(restore(JSON.stringify(backup), database)).rejects.toThrow(/FOREIGN KEY/)
    expect(await count('families')).toBe(0)
  })

  it.each([
    ['older', '0001_initial_schema.sql', 'The backup is older than the database'],
    ['newer', '9999_later.sql', 'The database is older than the backup'],
  ])('refuses a backup %s than the database: a migration could have changed the data', async (_, migration, message) => {
    const { text } = await loseEverything()
    const damaged = JSON.stringify({ ...(JSON.parse(text) as Backup), migration })
    await expect(restore(damaged, database)).rejects.toThrow(message)
    await expect(restore(damaged, database)).rejects.toThrow(migration)
    expect(await count('families')).toBe(0)
  })

  it('accepts a database that does not have yet a table added by a later migration', async () => {
    const { text } = await loseEverything()
    const backup = JSON.parse(text) as Backup
    delete backup.tables.ingredients
    const older: Database = {
      ...database,
      query: async (statements) => {
        if (statements.some((sql) => sql.includes('"ingredients"'))) throw new Error('no such table: ingredients')
        return (await database.query(statements)).map((rows) => rows.filter(({ name }) => name !== 'ingredients'))
      },
    }
    expect(await restore(JSON.stringify(backup), older)).toMatchObject({ recipes: 2 })
  })

  it.each<[string, (backup: Backup) => unknown, string]>([
    ['cut short', (backup) => JSON.stringify(backup).slice(0, -20), 'not a complete Kinnook backup'],
    ['of another kind', () => '{"format":2}', 'not a complete Kinnook backup'],
    ['with no object inside', () => 'null', 'not a complete Kinnook backup'],
    ['with a row that lacks a value', (backup) => backup.tables.items!.rows[0]!.pop(), 'items'],
    ['with a value that is not text or a number', (backup) => (backup.tables.items!.rows[0]![2] = {} as never), 'items'],
    ['with a table the database lacks', (backup) => (backup.tables.pets = { columns: ['rowid'], rows: [] }), 'pets'],
    ['with a column the database lacks', (backup) => backup.tables.items!.columns.splice(1, 1, 'x) --'), 'x) --'],
  ])('refuses a backup %s', async (_, damage, message) => {
    const { text } = await loseEverything()
    const backup = JSON.parse(text) as Backup
    const damaged = damage(backup)
    await expect(restore(typeof damaged === 'string' && /^[{n]/.test(damaged) ? damaged : JSON.stringify(backup), database)).rejects.toThrow(message)
    expect(await count('families')).toBe(0)
  })

  it('asks for the migrations when the tables are missing', async () => {
    const { text } = await loseEverything()
    const unmigrated: Database = { query: async (statements) => statements.map(() => []), load: () => Promise.reject(new Error('written')) }
    await expect(restore(text, unmigrated)).rejects.toThrow('migrations')
  })

  it('asks for the migrations also when none has been applied', async () => {
    const { text } = await loseEverything()
    const query: Database['query'] = async (statements) =>
      (await database.query(statements)).map((rows, n) => (statements[n]!.includes('FROM d1_migrations') ? [] : rows))
    await expect(restore(text, { ...database, query })).rejects.toThrow('apply the migrations to the database first')
  })

  it('says so when the database does not have all the rows afterwards', async () => {
    const { text } = await loseEverything()
    await expect(restore(text, { ...database, load: async () => {} })).rejects.toThrow('families')
  })
})

describe('revoking every access after D1 Time Travel', () => {
  it('refuses the old devices, invites and calendar links that came back', async () => {
    const [marta, luca] = await createRossi()
    const { token: feed } = await (await send(marta, '/calendar-link', {})).json<{ token: string }>()
    const { token: invite } = await (await send(luca, '/invites', {})).json<{ token: string }>()
    await env.DB.prepare(`UPDATE members SET ics_token_lineage = '["m"]' WHERE id = 'z'`).run()
    const statuses = async () => [
      (await marta.call('/me')).status, (await luca.call('/me')).status, (await call(`/ics/${feed}`)).status,
      (await call('/join/preview', { method: 'POST', body: { token: invite } })).status,
    ]
    expect(await statuses()).toEqual([200, 200, 200, 200])

    await revokeAccess(database)

    expect(await statuses()).toEqual([401, 401, 404, 404])
    for (const table of EXCLUDED_TABLES.filter((table) => table !== 'rate_limits')) expect(await count(table)).toBe(0)
    const { results } = await env.DB.prepare('SELECT DISTINCT ics_token_hash, ics_token_lineage FROM members').all()
    expect(results).toEqual([{ ics_token_hash: null, ics_token_lineage: '[]' }])
    expect(await count('members')).toBe(3)
  })

  it('says so when something is still there', async () => {
    await createRossi()
    const deaf: Database = { ...database, query: (statements) => database.query(statements.filter((sql) => sql.startsWith('SELECT'))) }
    await expect(revokeAccess(deaf)).rejects.toThrow('still')
  })
})
