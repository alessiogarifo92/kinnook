import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { backupKey, KEY_PREFIX } from '../worker/lib/backup-format.ts'
import { restore, type Database } from './restore.ts'

const USAGE = `Usage:
  npm run backup:list -- --from <local|remote> [--env preview]
  npm run backup:restore -- <YYYY-MM-DD> --from <local|remote> --to <local|remote> [--env preview]
Without --env both the backups and the database are those of production. See docs/backup.md.`

type Place = 'local' | 'remote'
/** `env` is empty for production, like in wrangler. */
type Source = { from: Place; env: '' | 'preview' }
export type Options = (Source & { command: 'list' }) | (Source & { command: 'restore'; date: string; to: Place })

/** Runs wrangler with these arguments and gives what it prints; fails if wrangler does. */
export type Run = (args: string[]) => Promise<string>

export function readOptions(argv: string[]): Options {
  try {
    const { positionals, values } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { from: { type: 'string' }, to: { type: 'string' }, env: { type: 'string', default: '' } },
    })
    const [command, date = '', ...rest] = positionals
    const { from, to, env } = values
    if (isPlace(from) && (env === '' || env === 'preview') && rest.length === 0) {
      if (command === 'list' && date === '' && to === undefined) return { command, from, env }
      if (command === 'restore' && /^\d{4}-\d{2}-\d{2}$/.test(date) && isPlace(to)) return { command, date, from, to, env }
    }
  } catch {
    // An unknown option: the usage says which ones there are.
  }
  throw new Error(USAGE)
}

const isPlace = (value: unknown): value is Place => value === 'local' || value === 'remote'

/** The backups of `from` and the database of `to`, reached with wrangler. */
export function connect(run: Run, { from, to = 'local', env }: Source & { to?: Place }) {
  const kv = (...args: string[]) => run(['kv', 'key', ...args, '--binding', 'BACKUPS', `--${from}`, `--env=${env}`])
  const d1 = (...args: string[]) => run(['d1', 'execute', 'DB', ...args, `--${to}`, `--env=${env}`])

  const backups = {
    async dates() {
      const keys = JSON.parse(await kv('list', '--prefix', KEY_PREFIX)) as { name: string }[]
      return keys.map(({ name }) => name.slice(KEY_PREFIX.length, -'.json'.length)).sort()
    },
    read: (date: string) => kv('get', backupKey(date), '--text'),
  }
  const database: Database = {
    async query(statements) {
      const answers = JSON.parse(await d1('--json', '--command', statements.join(';'))) as { results: Record<string, unknown>[] }[]
      return answers.map(({ results }) => results)
    },
    async load(statements) {
      const dir = mkdtempSync(join(tmpdir(), 'kinnook-restore-'))
      try {
        const file = join(dir, 'restore.sql')
        writeFileSync(file, statements.map((sql) => `${sql};\n`).join(''), { mode: 0o600 })
        await d1('--yes', '--file', file)
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
  }
  return { backups, database }
}

/** Does what the options ask and gives the text to show. */
export async function runCommand(run: Run, options: Options) {
  const { backups, database } = connect(run, options)
  const dates = await backups.dates()
  if (options.command === 'list') return dates.join('\n') || 'There are no backups.'

  const { date, to } = options
  if (!dates.includes(date)) throw new Error(`There is no backup of ${date}. Available: ${dates.join(', ') || 'none'}`)
  const counts = await restore(await backups.read(date), database)
  const lines = Object.entries(counts).map(([table, count]) => `  ${table}: ${count}`)
  return [`Restored the backup of ${date} into the ${to} database. Rows:`, ...lines].join('\n')
}
