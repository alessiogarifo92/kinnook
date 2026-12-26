/**
 * What a backup holds, shared by the Worker that writes it (worker/backup.ts) and by the script that restores it
 * (scripts/restore.ts). Keep it free of Cloudflare and Node code.
 */

/** Parents before the tables that refer to them, so that a restore can insert them in this order. */
export const BACKUP_TABLES = [
  'families', 'members', 'items', 'events', 'event_members', 'event_exceptions', 'expenses', 'expense_shares', 'recipes',
  'ingredients',
]

/** Never copied: a restore must not bring back an access that has been revoked in the meantime. */
export const EXCLUDED_TABLES = ['sessions', 'invites', 'rate_limits']

/** Same reason: columns left out of a table that is copied. After a restore they have their default. */
const EXCLUDED_COLUMNS: Record<string, string[]> = { members: ['ics_token_hash', 'ics_token_lineage'] }

export const isExcluded = (table: string, column: string) => EXCLUDED_COLUMNS[table]?.includes(column) ?? false

export const FORMAT = 1

export type Value = string | number | null

export type Backup = {
  format: typeof FORMAT
  createdAt: string
  /** `rowid` is the first column: the order of arrival, which balances, equal splits and lists follow. */
  tables: Record<string, { columns: string[]; rows: Value[][] }>
}

export const KEY_PREFIX = 'backup-'

/** One key a day (UTC), so that keys sort by date. */
export const backupKey = (date: string) => `${KEY_PREFIX}${date}.json`
