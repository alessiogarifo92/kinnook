import { BACKUP_TABLES, FORMAT, isExcluded, LAST_MIGRATION, type Backup, type Value } from '../worker/lib/backup-format.ts'

/** The database to restore into. The command line reaches it with wrangler, the tests with a binding. */
export type Database = {
  /** The rows of each statement. */
  query(statements: string[]): Promise<Record<string, unknown>[][]>
  /** Runs all the statements or, if one fails, none. */
  load(statements: string[]): Promise<void>
}

/**
 * Loads a backup into an empty database with the same migrations as the one it was made from. Returns how many rows each
 * table got.
 */
export async function restore(text: string, database: Database) {
  const { migration, tables } = readBackup(text)

  const [all] = await database.query(["SELECT name FROM sqlite_master WHERE type = 'table'"])
  const names = all!.map(({ name }) => String(name))
  if (!names.includes('d1_migrations')) throw new Error(UNMIGRATED)
  const present = BACKUP_TABLES.filter((table) => names.includes(table))
  await checkMigration(database, migration)

  const schema = await database.query(present.map((table) => `PRAGMA table_info("${table}")`))
  const known = new Map(present.map((table, n) => [table, ['rowid', ...schema[n]!.map(({ name }) => name)]]))
  for (const [table, { columns }] of Object.entries(tables)) {
    const unknown = columns.find((column) => !known.get(table)?.includes(column))
    if (unknown) throw new Error(`The backup is damaged: with the same migrations, the database has no "${unknown}" in "${table}".`)
  }
  if (Object.values(await countRows(database, present)).some((count) => count > 0)) {
    throw new Error('The database is not empty: a backup is only restored into an empty one. Nothing was changed.')
  }

  const inserts = present.flatMap((table) => insertRows(table, tables[table]))
  if (inserts.length > 0) await database.load(inserts)

  const counts = await countRows(database, present)
  for (const table of present) {
    const expected = tables[table]?.rows.length ?? 0
    if (counts[table] !== expected) throw new Error(`"${table}" has ${counts[table]} rows instead of ${expected}: do not use this database.`)
  }
  return counts
}

const UNMIGRATED = 'Tables are missing: apply the migrations to the database first.'

/** Later migrations have to run on the restored rows: applied before, those that change data would find none. */
async function checkMigration(database: Database, migration: string) {
  const [last] = await database.query([LAST_MIGRATION])
  if (last!.length === 0) throw new Error(UNMIGRATED)
  const applied = String(last![0]!.name)
  if (applied === migration) return
  const [state, advice] =
    applied > migration
      ? ['The backup is older than the database', 'use a new database, restore before applying the later migrations']
      : ['The database is older than the backup', 'apply the migrations up to that of the backup']
  throw new Error(
    `${state}: the backup has migrations up to ${migration}, the database up to ${applied}. Nothing was changed: ${advice} (docs/backup.md, "An older backup").`,
  )
}

/**
 * Ends every access: devices, invites and calendar links. For a database taken back in time with D1 Time Travel, where
 * those revoked in the meantime work again. The emails that let the creators back in stay (docs/backup.md).
 */
export async function revokeAccess(database: Database) {
  const results = await database.query([
    'DELETE FROM sessions',
    'DELETE FROM invites',
    "UPDATE members SET ics_token_hash = NULL, ics_token_lineage = '[]'",
    'SELECT (SELECT count(*) FROM sessions) + (SELECT count(*) FROM invites) + (SELECT count(ics_token_hash) FROM members) AS n',
  ])
  if (results.at(-1)?.[0]?.n !== 0) throw new Error('Some sessions, invites or calendar links are still there: run the command again.')
}

async function countRows(database: Database, tables: string[]): Promise<Record<string, number>> {
  const results = await database.query(tables.map((table) => `SELECT count(*) AS n FROM "${table}"`))
  return Object.fromEntries(tables.map((table, n) => [table, Number(results[n]![0]!.n)]))
}

function readBackup(text: string) {
  let backup: Partial<Backup> | null = null
  try {
    backup = JSON.parse(text) as Partial<Backup> | null
  } catch {
    // Said below.
  }
  if (backup?.format !== FORMAT || !backup.tables || !backup.migration) throw new Error('This is not a complete Kinnook backup.')
  const { migration, tables } = backup
  for (const [table, { columns, rows }] of Object.entries(tables)) {
    if (!BACKUP_TABLES.includes(table)) throw new Error(`The backup has an unknown table, "${table}": use the version of Kinnook that wrote it.`)
    if (!rows.every((row) => row.length === columns.length && row.every(isValue))) throw new Error(`The backup has a damaged row in "${table}".`)
  }
  return { migration, tables }
}

const isValue = (value: unknown) => value === null || typeof value === 'string' || typeof value === 'number'

/** One statement per row, `rowid` included, so that the order of arrival stays the same. */
function insertRows(table: string, { columns, rows }: Backup['tables'][string] = { columns: [], rows: [] }) {
  const kept = columns.map((_, n) => n).filter((n) => !isExcluded(table, columns[n]!))
  const names = kept.map((n) => `"${columns[n]}"`).join(', ')
  return rows.map((row) => `INSERT INTO "${table}" (${names}) VALUES (${kept.map((n) => toSql(row[n]!)).join(', ')})`)
}

/** Text goes in hex: wrangler looks for `;` and transactions in the file, and would find those that people wrote. */
function toSql(value: Value) {
  if (typeof value !== 'string') return String(value)
  const hex = Array.from(new TextEncoder().encode(value), (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `CAST(X'${hex}' AS TEXT)`
}
