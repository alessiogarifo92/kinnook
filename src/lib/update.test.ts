import { afterEach, beforeEach, expect, it, vi, type MockInstance } from 'vitest'

const update = vi.fn(async () => {})
const register = vi.fn(async () => ({ update }))
let listen: MockInstance<typeof document.addEventListener>
let worker: EventTarget & { register: typeof register }

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  listen = vi.spyOn(document, 'addEventListener')
  worker = Object.assign(new EventTarget(), { register })
  Object.defineProperty(navigator, 'serviceWorker', { value: worker, configurable: true })
  document.head.innerHTML = '<script src="/assets/index-old.js"></script><link rel="stylesheet" href="/assets/index-old.css"><link rel="icon" href="/icons/icon.svg">'
})
afterEach(() => {
  // Every test starts its own copy of the module.
  for (const [type, listener] of listen.mock.calls) document.removeEventListener(type, listener)
  listen.mockRestore()
  Reflect.deleteProperty(navigator, 'serviceWorker')
  document.head.innerHTML = ''
})

async function start() {
  const module = await import('./update.ts')
  module.startServiceWorker()
  window.dispatchEvent(new Event('load'))
  await vi.waitFor(() => expect(register).toHaveBeenCalledOnce())
  await Promise.resolve()
  return module
}
const announce = (data: unknown) => worker.dispatchEvent(new MessageEvent('message', { data }))

it('registers once the page has loaded, always asking the server for the worker', async () => {
  await start()
  expect(register).toHaveBeenCalledWith('/sw.js', { updateViaCache: 'none' })
})

it('looks for a new version when the app comes back', async () => {
  await start()
  document.dispatchEvent(new Event('visibilitychange'))
  expect(update).toHaveBeenCalledOnce()
})

it.each([
  ['the same files', false, ['/', '/assets/index-old.js', '/assets/index-old.css']],
  ['another script', true, ['/', '/assets/index-new.js', '/assets/index-old.css']],
  ['another style', true, ['/', '/assets/index-old.js', '/assets/index-new.css']],
])('a worker with %s: update ready %s', async (_, expected, shellFiles) => {
  const { isUpdateReady } = await start()
  expect(isUpdateReady()).toBe(false)
  announce({ shellFiles })
  expect(isUpdateReady()).toBe(expected)
})

it('waits while something holds it', async () => {
  const { isUpdateReady, holdUpdate, releaseUpdate } = await start()
  announce({ shellFiles: ['/'] })
  holdUpdate('one')
  holdUpdate('two')
  holdUpdate('two')
  releaseUpdate('one')
  expect(isUpdateReady()).toBe(false)
  releaseUpdate('two')
  expect(isUpdateReady()).toBe(true)
})

it('ignores other messages', async () => {
  const { isUpdateReady } = await start()
  announce(null)
  announce({ something: 'else' })
  expect(isUpdateReady()).toBe(false)
})

it('does without a worker when the browser has none or refuses it', async () => {
  register.mockRejectedValueOnce(new Error('private window'))
  await start()
  document.dispatchEvent(new Event('visibilitychange'))
  expect(update).not.toHaveBeenCalled()

  Reflect.deleteProperty(navigator, 'serviceWorker')
  vi.resetModules()
  const { startServiceWorker } = await import('./update.ts')
  expect(startServiceWorker).not.toThrow()
})
