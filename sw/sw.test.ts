import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ORIGIN = 'https://kinnook.test'
const HTML = '<script type="module" src="/assets/index-a.js"></script>'
type Listener = (event: object) => void

let listeners: Record<string, Listener>
/** Name of a cache, then address, then answer. */
let stored: Map<string, Map<string, Response>>
let network: Record<string, () => Response | Promise<Response>>
let requests: Request[]
const client = { postMessage: vi.fn() }
const skipWaiting = vi.fn(async () => {})
const claim = vi.fn(async () => {})

const html = (body = HTML) => () => new Response(body, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
const script = (body: string) => () => new Response(body, { headers: { 'Content-Type': 'text/javascript' } })
const offline = () => Promise.reject(new TypeError('Failed to fetch'))
const path = (request: Request | string) => new URL(typeof request === 'string' ? request : request.url, ORIGIN).pathname

beforeEach(async () => {
  listeners = {}
  stored = new Map()
  requests = []
  network = { '/': html(), '/assets/index-a.js': script('a') }
  vi.clearAllMocks()
  vi.stubGlobal('SHELL', { version: 'v2', files: ['/', '/assets/index-a.js'] })
  vi.stubGlobal('self', {
    addEventListener: (type: string, listener: Listener) => (listeners[type] = listener),
    location: { origin: ORIGIN },
    skipWaiting,
    clients: { claim, matchAll: async () => [client] },
  })
  vi.stubGlobal('caches', {
    keys: async () => [...stored.keys()],
    delete: async (name: string) => stored.delete(name),
    open: async (name: string) => {
      const cache = stored.get(name) ?? new Map<string, Response>()
      stored.set(name, cache)
      return {
        put: async (key: string, response: Response) => void cache.set(path(key), response),
        match: async (key: string) => cache.get(path(key))?.clone(),
      }
    },
  })
  vi.stubGlobal('Request', class extends Request {
    constructor(input: string | URL | Request, init?: RequestInit) {
      super(typeof input === 'string' ? new URL(input, ORIGIN) : input, init)
    }
  })
  vi.stubGlobal('fetch', async (request: Request) => {
    requests.push(request)
    return network[path(request)]!()
  })
  vi.resetModules()
  await import('./sw.ts')
})
afterEach(() => vi.useRealTimers())

/** Runs a life cycle event to its end. */
async function run(type: 'install' | 'activate') {
  let done: Promise<unknown> = Promise.resolve()
  listeners[type]!({ waitUntil: (promise: Promise<unknown>) => (done = promise) })
  await done
}
/** The answer of the worker, or null when it leaves the request to the browser. */
function ask(address: string, { method = 'GET', mode = 'cors' } = {}) {
  let answer: Promise<Response> | null = null
  const request = { url: new URL(address, ORIGIN).href, method, mode }
  listeners.fetch!({ request, respondWith: (promise: Promise<Response>) => (answer = promise) })
  return answer as Promise<Response> | null
}
const open = async (address: string) => (await ask(address, { mode: 'navigate' })!).text()

describe('install', () => {
  it('saves the shell, revalidated, and does not wait for the old worker to go', async () => {
    await run('install')
    expect([...stored.get('kinnook-shell-v2')!.keys()]).toEqual(['/', '/assets/index-a.js'])
    expect(requests.map(({ cache }) => cache)).toEqual(['no-cache', 'no-cache'])
    expect(skipWaiting).toHaveBeenCalledOnce()
  })

  it.each([
    ['a file that fails', '/assets/index-a.js', () => new Response('', { status: 500 })],
    ['a file that is not there yet, answered with the page', '/assets/index-a.js', html()],
    ['a page of another deploy', '/', html('<script src="/assets/index-b.js"></script>')],
    ['no connection', '/', offline],
  ])('saves nothing with %s, so that it is tried again', async (_, address, answer) => {
    network[address] = answer
    await expect(run('install')).rejects.toThrow()
    expect(stored.size).toBe(0)
    expect(skipWaiting).not.toHaveBeenCalled()
  })
})

it('activate: deletes the older shells only, takes the open pages and tells them its files', async () => {
  for (const name of ['kinnook-shell-v1', 'kinnook-shell-v2', 'something-else']) stored.set(name, new Map())
  await run('activate')
  expect([...stored.keys()]).toEqual(['kinnook-shell-v2', 'something-else'])
  expect(claim).toHaveBeenCalledOnce()
  expect(client.postMessage).toHaveBeenCalledWith({ shellFiles: ['/', '/assets/index-a.js'] })
})

describe('requests', () => {
  beforeEach(async () => {
    await run('install')
    requests.length = 0
  })

  it.each([
    ['the API', '/api/items', {}],
    ['a page of the API', '/api/ics/token', { mode: 'navigate' }],
    ['what is not a GET', '/', { method: 'POST' }],
    ['other sites', 'https://example.com/', {}],
    ['files outside the shell', '/manifest.webmanifest', {}],
  ])('leaves %s to the browser', (_, address, init) => {
    expect(ask(address, init)).toBeNull()
  })

  it('a page comes from the network, so that a deploy shows at once', async () => {
    network['/spesa'] = html('new')
    expect(await open('/spesa')).toBe('new')
  })

  it('a page is the saved one without a connection, for every address', async () => {
    network['/spesa'] = offline
    expect(await open('/spesa')).toBe(HTML)
  })

  it('a page is the saved one when the server fails', async () => {
    network['/'] = () => new Response('down', { status: 503 })
    expect(await open('/')).toBe(HTML)
  })

  it('a page is the saved one when the network does not answer in time', async () => {
    vi.useFakeTimers()
    network['/'] = () => new Promise(() => {})
    const answer = open('/')
    await vi.advanceTimersByTimeAsync(3000)
    expect(await answer).toBe(HTML)
  })

  it('without a saved page, waits for the network, or fails as it does', async () => {
    stored.clear()
    network['/'] = () => new Response('down', { status: 503 })
    expect(await open('/')).toBe('down')
    network['/'] = offline
    await expect(open('/')).rejects.toThrow('Failed to fetch')
  })

  it('goes on with the network when the storage of the browser fails', async () => {
    vi.stubGlobal('caches', { open: () => Promise.reject(new Error('Internal error')) })
    expect(await (await ask('/assets/index-a.js')!).text()).toBe('a')
    network['/'] = () => new Response('down', { status: 503 })
    expect(await open('/')).toBe('down')
    network['/'] = offline
    await expect(open('/')).rejects.toThrow('Failed to fetch')
  })

  it('files of the shell are the saved ones, or come from the network if the browser deleted them', async () => {
    expect(await (await ask('/assets/index-a.js')!).text()).toBe('a')
    expect(requests).toEqual([])
    stored.clear()
    expect(await (await ask('/assets/index-a.js')!).text()).toBe('a')
    expect(requests).toHaveLength(1)
  })
})
