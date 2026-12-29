/**
 * What a backup holds, shared by the Worker that writes it (worker/backup.ts) and by the script that restores it
 * (scripts/restore.ts). Keep it free of Cloudflare and Node code.
 */

/** Parents before the tables that refer to them, so that a restore can insert them in this order. */
export const BACKUP_TABLES = [
  'families', 'members', 'items', 'events', 'event_members', 'event_exceptions', 'expenses', 'expense_shares', 'recipes',
  'ingredients', 'recovery_emails',
]

/** Never copied: a restore must not bring back an access that has been revoked in the meantime. */
export const EXCLUDED_TABLES = ['sessions', 'invites', 'rate_limits', 'email_codes']

/** Same reason: columns left out of a table that is copied. After a restore they have their default. */
const EXCLUDED_COLUMNS: Record<string, string[]> = { members: ['ics_token_hash', 'ics_token_lineage'] }

export const isExcluded = (table: string, column: string) => EXCLUDED_COLUMNS[table]?.includes(column) ?? false

export const FORMAT = 1

export type Value = string | number | null

export type Backup = {
  format: typeof FORMAT
  createdAt: string
  /** The last one applied to the database: a later one can change the data, not only add columns. */
  migration: string
  /** `rowid` is the first column: the order of arrival, which balances, equal splits and lists follow. */
  tables: Record<string, { columns: string[]; rows: Value[][] }>
}

export const KEY_PREFIX = 'backup-'

/** One key a day (UTC), so that keys sort by date. */
export const backupKey = (date: string) => `${KEY_PREFIX}${date}.json`

/** The day of a backup, or null for any other key: those are neither listed nor deleted. */
export const backupDate = (key: string) => /^backup-(\d{4}-\d{2}-\d{2})\.json$/.exec(key)?.[1] ?? null

/** Kept next to the backup, so that the list shows one that has shrunk. */
export type Metadata = { rows: number; bytes: number; migration: string }

/** SQL: the last migration applied by wrangler. By name: the ids follow the order in which they were applied. */
export const LAST_MIGRATION = 'SELECT name FROM d1_migrations ORDER BY name DESC LIMIT 1'
