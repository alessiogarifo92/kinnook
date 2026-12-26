// The service worker (sw/sw.ts) opens the app without a connection. A page is always asked to the network first, so an app
// that is opened shows the last deploy. One that stays open for days gets it here: the worker says which files it has, and
// if they are not those of this page, the next change of screen loads the page again. Nothing being typed is lost.

let ready = false
const holds = new Set<unknown>()

/** Whether this page is older than the version saved on the device, and loading it again now would lose nothing. */
export const isUpdateReady = () => ready && holds.size === 0

/** Keeps this version going while the page has something that only it knows, until `releaseUpdate` with the same key. */
export const holdUpdate = (key: unknown) => void holds.add(key)
export const releaseUpdate = (key: unknown) => void holds.delete(key)

export function loadPage(path: string, replace: boolean) {
  if (replace) window.location.replace(path)
  else window.location.assign(path)
}

/** The scripts and styles that this page was built with. */
const ownFiles = () =>
  [...document.querySelectorAll('script[src], link[rel="stylesheet"]')].map((el) => el.getAttribute('src') ?? el.getAttribute('href')!)

function onMessage({ data }: MessageEvent) {
  const files = (data as { shellFiles?: string[] } | null)?.shellFiles
  if (files) ready = !ownFiles().every((file) => files.includes(file))
}

/** Call it before the page has loaded. Without a worker the app works the same, with a connection. */
export function startServiceWorker() {
  if (!('serviceWorker' in navigator)) return
  navigator.serviceWorker.addEventListener('message', onMessage)
  let registration: ServiceWorkerRegistration | undefined
  // After the first load, which would otherwise share the connection with the files to save.
  const register = () =>
    void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(
      (registered) => (registration = registered),
      () => {},
    )
  window.addEventListener('load', register, { once: true })
  document.addEventListener('visibilitychange', () => {
    // It fails without a connection: the next time will do.
    if (document.visibilityState === 'visible') registration?.update().catch(() => {})
  })
}
