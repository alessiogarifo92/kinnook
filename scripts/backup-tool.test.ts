import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { connect, readOptions, runCommand } from './backup-tool.ts'

const DATE = '2026-12-26'
const REMOTE = { command: 'restore', date: DATE, from: 'remote', to: 'local', env: '' } as const

/** Stands in for wrangler: `answer` gives its output, `calls` has the arguments it got. */
function fakeWrangler(answer: (args: string[]) => string) {
  const calls: string[][] = []
  const run = async (args: string[]) => {
    calls.push(args)
    return answer(args)
  }
  return { calls, run }
}

describe('options', () => {
  it('name the backup, where it is and where it goes', () => {
    expect(readOptions(['restore', DATE, '--from', 'remote', '--to', 'local'])).toEqual(REMOTE)
    expect(readOptions(['restore', DATE, '--from', 'remote', '--to', 'remote', '--env', 'preview'])).toMatchObject({ to: 'remote', env: 'preview' })
    expect(readOptions(['revoke-access', '--to', 'remote'])).toEqual({ command: 'revoke-access', to: 'remote', env: '' })
    expect(readOptions(['list', '--from', 'local'])).toMatchObject({ command: 'list', from: 'local', env: '' })
  })

  it.each([
    ['no command', []],
    ['an unknown command', ['delete', '--from', 'local']],
    ['no source', ['list']],
    ['no date', ['restore', '--from', 'local', '--to', 'local']],
    ['a date that is not one', ['restore', '26/12/2026', '--from', 'local', '--to', 'local']],
    ['no target', ['restore', DATE, '--from', 'remote']],
    ['an unknown target', ['restore', DATE, '--from', 'remote', '--to', 'production']],
    ['a target for the list', ['list', '--from', 'local', '--to', 'remote']],
    ['no database to revoke the access to', ['revoke-access']],
    ['a source of the access to revoke', ['revoke-access', '--from', 'local', '--to', 'local']],
    ['an unknown environment', ['list', '--from', 'local', '--env', 'staging']],
    ['an unknown option', ['list', '--from', 'local', '--force']],
    ['too many words', ['restore', DATE, DATE, '--from', 'local', '--to', 'local']],
  ])('are refused with %s, and the usage is shown', (_, argv) => {
    expect(() => readOptions(argv)).toThrow('Usage:')
  })
})

describe('the environment', () => {
  const list = ['list', '--from', 'remote']
  it.each([
    ['production when nothing is said', list, undefined, ''],
    ['production when the variable is empty', list, '', ''],
    ['that of CLOUDFLARE_ENV', list, 'preview', 'preview'],
    ['that of --env', [...list, '--env', 'preview'], undefined, 'preview'],
    ['the same in both', [...list, '--env', 'preview'], 'preview', 'preview'],
  ])('is %s', (_, argv, variable, env) => {
    expect(readOptions(argv, variable)).toEqual({ command: 'list', from: 'remote', env })
  })

  it('follows CLOUDFLARE_ENV up to wrangler, also to revoke the access', async () => {
    const { calls, run } = fakeWrangler(() => '[{"results":[{"n":0}]}]')
    const shown = await runCommand(run, readOptions(['revoke-access', '--to', 'remote'], 'preview'))
    expect(calls.map((args) => args.at(-1))).toEqual(['--env=preview'])
    expect(shown).toContain('the remote database of the preview')
  })

  it.each([
    ['--env and CLOUDFLARE_ENV that differ', [...list, '--env', ''], 'preview', 'do not agree'],
    ['an unknown CLOUDFLARE_ENV', list, 'staging', 'CLOUDFLARE_ENV'],
  ])('is refused with %s', (_, argv, variable, message) => {
    expect(() => readOptions(argv, variable)).toThrow(message)
  })

  it('is named by every command, errors included', async () => {
    const { run } = fakeWrangler(() => '[]')
    expect(await runCommand(run, { command: 'list', from: 'remote', env: '' })).toContain('of production')
    await expect(runCommand(run, { ...REMOTE, env: 'preview' })).rejects.toThrow('of the preview')
    const broken = () => Promise.reject(new Error('no network'))
    await expect(runCommand(broken, { command: 'revoke-access', to: 'remote', env: '' })).rejects.toThrow('the remote database of production: no network')
  })
})

describe('wrangler', () => {
  it('lists and reads the backups of the source', async () => {
    const { calls, run } = fakeWrangler((args) => (args[2] === 'list' ? '[{"name":"backup-2026-12-25.json"},{"name":"backup-2026-12-26.json","metadata":{"rows":87}},{"name":"backup-by-hand.json"},{"name":"backup-2026-12-26.json.old"}]' : 'text'))
    const { backups } = connect(run, REMOTE)
    expect(await backups.list()).toEqual([{ date: '2026-12-25' }, { date: DATE, metadata: { rows: 87 } }])
    expect(await backups.read(DATE)).toBe('text')
    expect(calls).toEqual([
      ['kv', 'key', 'list', '--prefix', 'backup-', '--binding', 'BACKUPS', '--remote', '--env='],
      ['kv', 'key', 'get', 'backup-2026-12-26.json', '--text', '--binding', 'BACKUPS', '--remote', '--env='],
    ])
  })

  it('queries the target', async () => {
    const { calls, run } = fakeWrangler(() => '[{"results":[{"n":1}],"success":true},{"results":[],"success":true}]')
    const { database } = connect(run, { ...REMOTE, env: 'preview' })
    expect(await database.query(['SELECT 1 AS n', 'SELECT 2'])).toEqual([[{ n: 1 }], []])
    expect(calls).toEqual([['d1', 'execute', 'DB', '--json', '--command', 'SELECT 1 AS n;SELECT 2', '--local', '--env=preview']])
  })

  it.each(['accepted', 'refused'])('loads through a file that only the owner can read, deleted also when %s', async (outcome) => {
    let file = ''
    const { run } = fakeWrangler((args) => {
      file = args[args.indexOf('--file') + 1]!
      expect(readFileSync(file, 'utf8')).toBe('INSERT 1;\nINSERT 2;\n')
      if (process.platform !== 'win32') expect(statSync(file).mode & 0o077).toBe(0)
      if (outcome === 'refused') throw new Error('refused')
      return ''
    })
    const loading = connect(run, REMOTE).database.load(['INSERT 1', 'INSERT 2'])
    await (outcome === 'refused' ? expect(loading).rejects.toThrow('refused') : loading)
    expect(file).not.toBe('')
    expect(existsSync(file)).toBe(false)
  })
})

// The shell of Windows has no such signals.
describe.skipIf(process.platform === 'win32')('a restore that is interrupted', () => {
  it.each(['SIGINT', 'SIGTERM', 'SIGHUP'] as const)('leaves no file behind: %s', async (signal) => {
    const dir = mkdtempSync(join(tmpdir(), 'kinnook-test-'))
    try {
      const script = `import { connect } from ${JSON.stringify(`${import.meta.dirname}/backup-tool.ts`)}
        const wait = () => { console.log('loading'); return new Promise(() => setInterval(() => {}, 1000)) }
        await connect(wait, { to: 'local', env: '' }).database.load(['INSERT 1'])`
      const child = spawn(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, TMPDIR: dir } })
      await once(child.stdout, 'data')
      expect(readdirSync(dir)).toHaveLength(1)
      child.kill(signal)
      expect(await once(child, 'exit')).toEqual([null, signal])
      expect(readdirSync(dir)).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('commands', () => {
  const list = (args: string[]) => (args[2] === 'list' ? '[{"name":"backup-2026-12-25.json"}]' : '')

  it('list shows date, rows, size and migration, latest last', async () => {
    const keys = JSON.stringify([
      { name: 'backup-2026-12-26.json', metadata: { rows: 12, bytes: 2_100, migration: '0006_row_versions.sql' } },
      { name: 'backup-2026-12-25.json', metadata: { rows: 1234, bytes: 1_234_567, migration: '0006_row_versions.sql' } },
      { name: 'backup-2026-12-24.json' },
    ])
    expect(await runCommand(fakeWrangler(() => keys).run, { command: 'list', from: 'local', env: '' })).toBe(
      [
        'Local backups of production:',
        '2026-12-24  size unknown',
        '2026-12-25      1234 rows    1205.6 KB  0006_row_versions.sql',
        '2026-12-26        12 rows       2.1 KB  0006_row_versions.sql',
      ].join('\n'),
    )
    expect(await runCommand(fakeWrangler(() => '[]').run, { command: 'list', from: 'local', env: '' })).toBe('Local backups of production: none.')
  })

  it('restore stops before touching the database when there is no backup of that day', async () => {
    const { calls, run } = fakeWrangler(list)
    await expect(runCommand(run, REMOTE)).rejects.toThrow('The remote backups of production have none of 2026-12-26. Available: 2026-12-25')
    expect(calls).toHaveLength(1)
  })

  it('revoke-access asks the database only, and says what comes next', async () => {
    const { calls, run } = fakeWrangler((args) => JSON.stringify(args[args.indexOf('--command') + 1]!.split(';').map(() => ({ results: [{ n: 0 }] }))))
    expect(await runCommand(run, { command: 'revoke-access', to: 'remote', env: 'preview' })).toContain('remove again')
    expect(calls).toHaveLength(1)
    expect(calls[0]).toEqual(expect.arrayContaining(['d1', '--remote', '--env=preview']))
  })
})
