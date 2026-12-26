import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { transformWithOxc, type Plugin } from 'vite'

/** Builds sw/sw.ts into /sw.js, with the list of the files of the app and a version that changes with any of them. */
export function serviceWorker(): Plugin {
  return {
    name: 'kinnook:service-worker',
    apply: 'build',
    // After the page, which Vite adds to the bundle at the end.
    enforce: 'post',
    applyToEnvironment: ({ name }) => name === 'client',
    async generateBundle(_, bundle) {
      const page = bundle['index.html']
      if (page?.type !== 'asset') return this.error('index.html is not in the bundle')
      const assets = Object.keys(bundle).filter((file) => /^assets\/.+\.(js|css|woff2)$/.test(file))
      const files = ['/', ...assets.sort().map((file) => `/${file}`)]
      // The names of the assets have the hash of their content.
      const version = createHash('sha256').update(files.join()).update(page.source).digest('hex').slice(0, 12)
      const { code } = await transformWithOxc(await readFile(`${import.meta.dirname}/sw.ts`, 'utf8'), 'sw.ts', { sourcemap: false })
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: `const SHELL = ${JSON.stringify({ version, files })};\n${code}` })
    },
  }
}
