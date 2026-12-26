import { existsSync, readFileSync, statSync } from 'node:fs'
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
    ['an unknown environment', ['list', '--from', 'local', '--env', 'staging']],
    ['an unknown option', ['list', '--from', 'local', '--force']],
    ['too many words', ['restore', DATE, DATE, '--from', 'local', '--to', 'local']],
  ])('are refused with %s, and the usage is shown', (_, argv) => {
    expect(() => readOptions(argv)).toThrow('Usage:')
  })
})

describe('wrangler', () => {
  it('lists and reads the backups of the source', async () => {
    const { calls, run } = fakeWrangler((args) => (args[2] === 'list' ? '[{"name":"backup-2026-12-25.json"},{"name":"backup-2026-12-26.json"}]' : 'text'))
    const { backups } = connect(run, REMOTE)
    expect(await backups.dates()).toEqual(['2026-12-25', DATE])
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

describe('commands', () => {
  const list = (args: string[]) => (args[2] === 'list' ? '[{"name":"backup-2026-12-25.json"}]' : '')

  it('list shows the dates, latest last', async () => {
    expect(await runCommand(fakeWrangler(list).run, { command: 'list', from: 'local', env: '' })).toBe('2026-12-25')
    expect(await runCommand(fakeWrangler(() => '[]').run, { command: 'list', from: 'local', env: '' })).toBe('There are no backups.')
  })

  it('restore stops before touching the database when there is no backup of that day', async () => {
    const { calls, run } = fakeWrangler(list)
    await expect(runCommand(run, REMOTE)).rejects.toThrow('There is no backup of 2026-12-26. Available: 2026-12-25')
    expect(calls).toHaveLength(1)
  })
})
