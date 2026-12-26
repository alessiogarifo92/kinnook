import { BACKUP_TABLES, backupDate, backupKey, FORMAT, isExcluded, KEY_PREFIX, LAST_MIGRATION, type Metadata } from './lib/backup-format.ts'

export const KEPT_BACKUPS = 30

/** D1 refuses a string over 2 MB, so the rows of a table come in pieces: this many bytes, plus one row. */
const PIECE_BYTES = 500_000

/**
 * Copies the database to the private storage, one key per day, and deletes the copies beyond the latest `KEPT_BACKUPS`.
 * They are deleted here and do not expire by themselves: if the job stops working, the last good ones stay.
 *
 * SQLite writes the JSON and the Worker only joins the pieces, to fit in the 10 ms of CPU of the free plan. Two queries,
 * however large the database is. The logs have no personal data.
 */
export async function backUp({ DB, BACKUPS }: Pick<Env, 'DB' | 'BACKUPS'>, at: Date) {
  const [last, ...schema] = await DB.batch<{ name: string }>(
    [LAST_MIGRATION, ...BACKUP_TABLES.map((table) => `PRAGMA table_info("${table}")`)].map((sql) => DB.prepare(sql)),
  )
  const migration = last!.results[0]!.name
  const columns = schema.map(({ results }, n) => [
    'rowid',
    ...results.map(({ name }) => name).filter((name) => !isExcluded(BACKUP_TABLES[n]!, name)),
  ])
  // One batch is one transaction: every table is read at the same moment.
  const contents = await DB.batch<{ rows: string; count: number }>(
    BACKUP_TABLES.map((table, n) => DB.prepare(selectRows(table, columns[n]!))),
  )
  // Nobody uses the app yet, or the data is gone: then the good backups must not be pushed out by empty ones.
  if (contents[BACKUP_TABLES.indexOf('families')]!.results.length === 0) {
    console.warn('backup skipped: there is no family')
    return
  }

  const tables = contents.map(
    ({ results }, n) =>
      `"${BACKUP_TABLES[n]}":{"columns":${JSON.stringify(columns[n])},"rows":[${results.map(({ rows }) => rows).join(',')}]}`,
  )
  const head = JSON.stringify({ format: FORMAT, createdAt: new Date().toISOString(), migration }).slice(0, -1)
  const file = new TextEncoder().encode(`${head},"tables":{${tables.join(',')}}}`)
  const key = backupKey(at.toISOString().slice(0, 10))
  const rows = contents.flatMap(({ results }) => results).reduce((sum, piece) => sum + piece.count, 0)
  const metadata: Metadata = { rows, bytes: file.byteLength, migration }
  await BACKUPS.put(key, file, { metadata })
  console.log(`backup saved: ${key}, ${rows} rows, ${file.byteLength} bytes`)

  try {
    await deleteOld(BACKUPS, key)
  } catch (error) {
    // The backup is there, and the next run tries again.
    console.error(`old backups not deleted: ${error}`)
  }
}

async function deleteOld(storage: KVNamespace, latest: string) {
  const { keys } = await storage.list({ prefix: KEY_PREFIX })
  // The list can lag behind the write.
  const saved = [...new Set([latest, ...keys.map(({ name }) => name).filter(backupDate)])].sort()
  for (const old of saved.slice(0, -KEPT_BACKUPS)) await storage.delete(old)
}

/** SQL: the rows of a table as JSON arrays, in order of arrival, joined in pieces. */
function selectRows(table: string, columns: string[]) {
  return `WITH lines AS (SELECT rowid AS id, json_array(${columns.map((name) => `"${name}"`).join(', ')}) AS line FROM "${table}"),
    pieces AS (SELECT id, line, sum(octet_length(line)) OVER (ORDER BY id) / ${PIECE_BYTES} AS piece FROM lines)
    SELECT group_concat(line, ',' ORDER BY id) AS rows, count(*) AS count FROM pieces GROUP BY piece ORDER BY piece`
}
