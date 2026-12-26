// The `npm run backup:...` commands: lists the backups, restores one, revokes every access. All with wrangler.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { readOptions, runCommand, type Run } from './backup-tool.ts'

const root = `${import.meta.dirname}/..`

const wrangler: Run = async (args) => {
  try {
    const { stdout } = await promisify(execFile)(process.execPath, [`${root}/node_modules/wrangler/bin/wrangler.js`, ...args], {
      cwd: root,
      // A backup is 25 MB at most.
      maxBuffer: 100 * 1024 * 1024,
      // Otherwise wrangler leaves a copy of what it prints, here the whole backup, in its log folder.
      env: { ...process.env, WRANGLER_WRITE_LOGS: 'false' },
    })
    return stdout
  } catch (error) {
    const { stdout, stderr } = error as { stdout?: string; stderr?: string }
    throw new Error(`wrangler ${args.slice(0, 3).join(' ')} failed:\n${stderr ?? ''}${stdout ?? ''}`, { cause: error })
  }
}

try {
  console.log(await runCommand(wrangler, readOptions(process.argv.slice(2), process.env.CLOUDFLARE_ENV)))
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
