import { api, ApiError } from '../../lib/api.ts'
import { apply, timeOf, type Change, type Item, type NewItem } from './list.ts'

/** Time between two reads of the list while it is on screen: a change must show on other phones within 5 seconds. */
export const POLL_MS = 3000
/** In a shop with a weak signal a call can hang for minutes and hold back everything after it. */
const TIMEOUT_MS = 10_000

const KEY = 'kinnook.items.'

/** What stays on the device: the last answer of the server, null before the first, and the changes it has not got yet. */
type Saved = { items: Item[] | null; queue: Change[] }

export type Snapshot = {
  /** The list with the changes still to send. Null until something is known. */
  items: Item[] | null
  /** Why the last exchange with the server failed. It is retried until it works. */
  problem: 'offline' | 'error' | null
  /** The error of a change that the server does not accept; it was dropped. Cleared by the next change. */
  refused: ApiError | null
}

function load(key: string): Saved | null {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as Saved | null
    const valid = saved && Array.isArray(saved.queue) && (saved.items === null || Array.isArray(saved.items))
    return valid ? saved : null
  } catch {
    return null
  }
}

/** Deletes the lists saved on this device, of any family. Stop their stores first. */
export function forgetLists() {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(KEY)) localStorage.removeItem(key)
  } catch {
    // Storage is switched off: nothing was saved.
  }
}

function send(change: Change, signal: AbortSignal) {
  const { type, id, ...body } = change
  switch (type) {
    case 'add':
      return api('/items', { method: 'POST', body: { id, ...body }, signal })
    case 'check':
      return api(`/items/${id}`, { method: 'PATCH', body, signal })
    case 'delete':
      return api(`/items/${id}`, { method: 'DELETE', signal })
  }
}

const isSame = (a: Change, b: Change) => a.type === b.type && a.id === b.id && a.at === b.at

/**
 * The shopping list of one family on this device. A change shows at once, waits in a queue saved on the device and is
 * sent in order. A change is dropped from the queue only when the server answered, so it may be sent twice.
 */
export function createListStore(familyId: string) {
  const key = KEY + familyId
  let saved: Saved = load(key) ?? { items: null, queue: [] }
  /** False once writing failed: from then on the list lives in memory only. */
  let canSave = true
  let problem: Snapshot['problem'] = null
  let refused: Snapshot['refused'] = null
  let snapshot = makeSnapshot()

  const listeners = new Set<() => void>()
  let started = false
  let watchers = 0
  let syncing = false
  let timer: ReturnType<typeof setTimeout> | undefined

  function makeSnapshot(): Snapshot {
    const { items, queue } = saved
    return { items: items || queue.length > 0 ? queue.reduce(apply, items ?? []) : null, problem, refused }
  }

  function emit() {
    snapshot = makeSnapshot()
    listeners.forEach((listener) => listener())
  }

  /** Starts from what is on the device, where another window of the app may have added its own changes. */
  function update(change: (current: Saved) => Saved) {
    saved = change((canSave && load(key)) || saved)
    try {
      if (canSave) localStorage.setItem(key, JSON.stringify(saved))
    } catch {
      canSave = false
    }
    emit()
  }

  function change(next: Change) {
    refused = null
    update(({ items, queue }) => ({ items, queue: [...queue, next] }))
    void sync()
  }

  /** Sends what is waiting, then reads the list if it is on screen. One at a time; the next one is planned at the end. */
  async function sync() {
    if (!started || syncing) return
    clearTimeout(timer)
    syncing = true
    try {
      while (started && (saved.queue.length > 0 || watchers > 0)) {
        const next = saved.queue[0]
        if (next) await flush(next)
        else {
          const items = await api<Item[]>('/items', { signal: AbortSignal.timeout(TIMEOUT_MS) })
          if (!Array.isArray(items)) throw new ApiError(200, 'invalid_response')
          if (!started) return
          problem = null
          update(({ queue }) => ({ items, queue }))
          if (saved.queue.length === 0) break
        }
      }
      if (problem) {
        problem = null
        emit()
      }
    } catch (error) {
      // The session is over: src/app/session.tsx was told and stops this store.
      if (error instanceof ApiError && error.status === 401) {
        started = false
        return
      }
      problem = error instanceof ApiError && error.status === 0 ? 'offline' : 'error'
      emit()
    } finally {
      syncing = false
      plan()
    }
  }

  async function flush(next: Change) {
    try {
      await send(next, AbortSignal.timeout(TIMEOUT_MS))
    } catch (error) {
      // 400 is the only answer that will never change. Anything else is worth another try.
      if (!(error instanceof ApiError) || error.status !== 400) throw error
      if (!started) return
      refused = error
      update(({ items, queue }) => ({ items, queue: queue.filter((other) => !isSame(other, next)) }))
      return
    }
    // Once stopped, what is saved stays as it is: the change is sent again the next time, which does no harm.
    if (!started) return
    update(({ items, queue }) => ({
      items: items && apply(items, next),
      queue: queue.filter((other) => !isSame(other, next)),
    }))
  }

  function plan() {
    clearTimeout(timer)
    const needed = watchers > 0 || saved.queue.length > 0
    if (started && needed && document.visibilityState === 'visible') timer = setTimeout(() => void sync(), POLL_MS)
  }

  function onVisibility() {
    if (document.visibilityState === 'visible') void sync()
    else clearTimeout(timer)
  }
  const onOnline = () => void sync()

  const find = (id: string) => snapshot.items?.find((item) => item.id === id)

  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    getSnapshot: () => snapshot,

    /** Begins to send the waiting changes, on any screen. Returns the function that stops everything. */
    start() {
      started = true
      document.addEventListener('visibilitychange', onVisibility)
      window.addEventListener('online', onOnline)
      void sync()
      return () => {
        started = false
        clearTimeout(timer)
        document.removeEventListener('visibilitychange', onVisibility)
        window.removeEventListener('online', onOnline)
      }
    },

    /** Keeps the list up to date while it is on screen. Returns the function that ends it. */
    watch() {
      watchers++
      void sync()
      return () => {
        watchers--
        plan()
      }
    },

    add(item: NewItem) {
      const id = crypto.randomUUID()
      change({ type: 'add', id, ...item, at: timeOf(undefined) })
      return id
    },
    check: (id: string, done: boolean) => change({ type: 'check', id, done, at: timeOf(find(id)) }),
    remove: (id: string) => change({ type: 'delete', id, at: timeOf(find(id)) }),
  }
}

export type ListStore = ReturnType<typeof createListStore>
