import { BACKUP_TABLES, FORMAT, isExcluded, type Backup, type Value } from '../worker/lib/backup-format.ts'

/** The database to restore into. The command line reaches it with wrangler, the tests with a binding. */
export type Database = {
  /** The rows of each statement. */
  query(statements: string[]): Promise<Record<string, unknown>[][]>
  /** Runs all the statements or, if one fails, none. */
  load(statements: string[]): Promise<void>
}

/** Loads a backup into an empty database that has the migrations. Returns how many rows each table got. */
export async function restore(text: string, database: Database) {
  const { tables } = readBackup(text)

  const schema = await database.query(BACKUP_TABLES.map((table) => `PRAGMA table_info("${table}")`))
  if (schema.some((columns) => columns.length === 0)) throw new Error('Tables are missing: apply the migrations to the database first.')
  const known = new Map(BACKUP_TABLES.map((table, n) => [table, ['rowid', ...schema[n]!.map(({ name }) => name)]]))
  for (const [table, { columns }] of Object.entries(tables)) {
    const unknown = columns.find((column) => !known.get(table)?.includes(column))
    if (unknown) throw new Error(`The database has no "${unknown}" in "${table}": it is older than the backup, apply the migrations first.`)
  }
  if (Object.values(await countRows(database)).some((count) => count > 0)) {
    throw new Error('The database is not empty: a backup is only restored into an empty one. Nothing was changed.')
  }

  const inserts = BACKUP_TABLES.flatMap((table) => insertRows(table, tables[table]))
  if (inserts.length > 0) await database.load(inserts)

  const counts = await countRows(database)
  for (const table of BACKUP_TABLES) {
    const expected = tables[table]?.rows.length ?? 0
    if (counts[table] !== expected) throw new Error(`"${table}" has ${counts[table]} rows instead of ${expected}: do not use this database.`)
  }
  return counts
}

async function countRows(database: Database): Promise<Record<string, number>> {
  const results = await database.query(BACKUP_TABLES.map((table) => `SELECT count(*) AS n FROM "${table}"`))
  return Object.fromEntries(BACKUP_TABLES.map((table, n) => [table, Number(results[n]![0]!.n)]))
}

function readBackup(text: string) {
  let backup: Partial<Backup> | null = null
  try {
    backup = JSON.parse(text) as Partial<Backup> | null
  } catch {
    // Said below.
  }
  if (backup?.format !== FORMAT || !backup.tables) throw new Error('This is not a complete Kinnook backup.')
  const { tables } = backup
  for (const [table, { columns, rows }] of Object.entries(tables)) {
    if (!BACKUP_TABLES.includes(table)) throw new Error(`The backup has an unknown table, "${table}": use the version of Kinnook that wrote it.`)
    if (!rows.every((row) => row.length === columns.length && row.every(isValue))) throw new Error(`The backup has a damaged row in "${table}".`)
  }
  return { tables }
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
