import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { backupDate, backupKey, KEY_PREFIX, type Metadata } from '../worker/lib/backup-format.ts'
import { restore, revokeAccess, type Database } from './restore.ts'

const USAGE = `Usage:
  npm run backup:list -- --from <local|remote> [--env preview]
  npm run backup:restore -- <YYYY-MM-DD> --from <local|remote> --to <local|remote> [--env preview]
  npm run backup:revoke-access -- --to <local|remote> [--env preview]
Without --env both the backups and the database are those of production. See docs/backup.md.`

type Place = 'local' | 'remote'
/** `env` is empty for production, like in wrangler. */
type Env = { env: '' | 'preview' }
export type Options = Env &
  (
    | { command: 'list'; from: Place }
    | { command: 'restore'; date: string; from: Place; to: Place }
    | { command: 'revoke-access'; to: Place }
  )

const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const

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
    if ((env === '' || env === 'preview') && rest.length === 0) {
      if (command === 'list' && date === '' && isPlace(from) && to === undefined) return { command, from, env }
      if (command === 'restore' && backupDate(backupKey(date)) && isPlace(from) && isPlace(to)) return { command, date, from, to, env }
      if (command === 'revoke-access' && date === '' && from === undefined && isPlace(to)) return { command, to, env }
    }
  } catch {
    // An unknown option: the usage says which ones there are.
  }
  throw new Error(USAGE)
}

const isPlace = (value: unknown): value is Place => value === 'local' || value === 'remote'

/** The backups of `from` and the database of `to`, reached with wrangler. */
export function connect(run: Run, { from = 'local', to = 'local', env }: Env & { from?: Place; to?: Place }) {
  const kv = (...args: string[]) => run(['kv', 'key', ...args, '--binding', 'BACKUPS', `--${from}`, `--env=${env}`])
  const d1 = (...args: string[]) => run(['d1', 'execute', 'DB', ...args, `--${to}`, `--env=${env}`])

  const backups = {
    /** The oldest first. */
    async list() {
      const keys = JSON.parse(await kv('list', '--prefix', KEY_PREFIX)) as { name: string; metadata?: Metadata }[]
      return keys
        .flatMap(({ name, metadata }) => {
          const date = backupDate(name)
          return date ? [{ date, metadata }] : []
        })
        .sort((a, b) => a.date.localeCompare(b.date))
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
      const cleanUp = () => rmSync(dir, { recursive: true, force: true })
      // A signal ends Node without running `finally`. Once cleaned up, it ends as it would have.
      const interrupted = (signal: NodeJS.Signals) => {
        cleanUp()
        process.kill(process.pid, signal)
      }
      for (const signal of SIGNALS) process.once(signal, interrupted)
      try {
        const file = join(dir, 'restore.sql')
        writeFileSync(file, statements.map((sql) => `${sql};\n`).join(''), { mode: 0o600 })
        await d1('--yes', '--file', file)
      } finally {
        cleanUp()
        for (const signal of SIGNALS) process.off(signal, interrupted)
      }
    },
  }
  return { backups, database }
}

/** Does what the options ask and gives the text to show. */
export async function runCommand(run: Run, options: Options) {
  const { backups, database } = connect(run, options)
  if (options.command === 'revoke-access') {
    await revokeAccess(database)
    return `No device, invite or calendar link has access to the ${options.to} database any more.
Now let yourself in with /recupero and remove again who had been removed, before you send links to the others (docs/backup.md).`
  }
  const saved = await backups.list()
  if (options.command === 'list') return saved.map(describe).join('\n') || 'There are no backups.'

  const { date, to } = options
  if (!saved.some((backup) => backup.date === date)) {
    throw new Error(`There is no backup of ${date}. Available: ${saved.map((backup) => backup.date).join(', ') || 'none'}`)
  }
  const counts = await restore(await backups.read(date), database)
  const lines = Object.entries(counts).map(([table, count]) => `  ${table}: ${count}`)
  return [`Restored the backup of ${date} into the ${to} database. Rows:`, ...lines].join('\n')
}

function describe({ date, metadata }: { date: string; metadata?: Metadata }) {
  if (!metadata) return `${date}  size unknown`
  const { rows, bytes, migration } = metadata
  return `${date}  ${String(rows).padStart(8)} rows  ${(bytes / 1024).toFixed(1).padStart(8)} KB  ${migration}`
}
