// The service worker: opens the app without a connection. Built by sw/plugin.ts into /sw.js, one version for each build.
// It never touches `/api`: what the app knows offline is in localStorage (src/lib/me.ts, src/sections/shopping/store.ts).

declare const self: ServiceWorkerGlobalScope
/** Written by the build. `files` has the page, `/`, and the scripts, styles and fonts made for it. */
declare const SHELL: { version: string; files: string[] }

const PREFIX = 'kinnook-shell-'
const CACHE = PREFIX + SHELL.version
/** With a weak signal the network can take minutes to fail. */
const WAIT_MS = 3000

/**
 * While a deploy is rolling out the server can answer with the page of another version, or with the page instead of a
 * file it does not have (public/_headers). Neither must be saved.
 */
async function download(file: string): Promise<[string, Response]> {
  const response = await fetch(new Request(file, { cache: 'no-cache' }))
  const isPage = response.headers.get('Content-Type')?.startsWith('text/html') ?? false
  if (!response.ok || response.redirected || isPage !== (file === '/')) throw new Error(`Unexpected answer for ${file}`)
  if (isPage) {
    const used = (await response.clone().text()).matchAll(/"(\/assets\/[^"]+)"/g)
    for (const [, asset] of used) if (!SHELL.files.includes(asset!)) throw new Error('The page is of another version')
  }
  return [file, response]
}

/** All or nothing. When it fails the browser tries again at the next check, and the older version goes on. */
async function install() {
  const answers = await Promise.all(SHELL.files.map(download))
  const cache = await caches.open(CACHE)
  await Promise.all(answers.map(([file, response]) => cache.put(file, response)))
  await self.skipWaiting()
}

async function activate() {
  const old = (await caches.keys()).filter((name) => name.startsWith(PREFIX) && name !== CACHE)
  await Promise.all(old.map((name) => caches.delete(name)))
  await self.clients.claim()
  // A page with other files is of an older version (src/lib/update.ts).
  for (const client of await self.clients.matchAll({ type: 'window' })) client.postMessage({ shellFiles: SHELL.files })
}

/** Undefined also when the storage of the browser fails: then the app needs the network, as without a worker. */
async function saved(file: string) {
  try {
    return await (await caches.open(CACHE)).match(file)
  } catch {
    return undefined
  }
}

/** From the network, so that a deploy shows at once; the saved one, the same for every address, if that does not work. */
async function openPage(request: Request) {
  const network = fetch(request)
  const late = new Promise<null>((resolve) => setTimeout(resolve, WAIT_MS, null))
  try {
    const response = await Promise.race([network, late])
    if (response && response.status < 500) return response
  } catch {
    // Without a connection.
  }
  return (await saved('/')) ?? network
}

self.addEventListener('install', (event) => event.waitUntil(install()))
self.addEventListener('activate', (event) => event.waitUntil(activate()))
self.addEventListener('fetch', (event) => {
  const { request } = event
  const { origin, pathname } = new URL(request.url)
  if (request.method !== 'GET' || origin !== self.location.origin || /^\/api(\/|$)/.test(pathname)) return
  if (request.mode === 'navigate') event.respondWith(openPage(request))
  // Their names change with their content.
  else if (SHELL.files.includes(pathname)) event.respondWith(saved(pathname).then((file) => file ?? fetch(request)))
})
