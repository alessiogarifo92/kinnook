import { api, ApiError, serverNow, TIMEOUT_MS } from '../../lib/api.ts'
import { apply, timeOf, type Change, type Item, type NewItem } from './list.ts'

/** Time between two reads of the list while it is on screen: a change must show on other phones within 5 seconds. */
export const POLL_MS = 3000

const KEY = 'kinnook.items.'

/**
 * What stays on the device: the last answer of the server with the changes it got since, and those it has not got yet.
 * `loaded` is false before the first answer: then `items` has only what was added here.
 */
type Saved = { items: Item[]; loaded: boolean; queue: Change[] }

export type Snapshot = {
  /** The list with the changes still to send. Until it is `loaded` there may be more than this. */
  items: Item[]
  loaded: boolean
  /** Some changes are still to send. */
  unsent: boolean
  /** Why the last exchange with the server failed; `unsent` if only the changes did. It is retried until it works. */
  problem: 'offline' | 'error' | 'unsent' | null
  /** The error of a change that the server does not accept; it was dropped. Cleared by the next change. */
  refused: ApiError | null
}

function load(key: string): Saved | null {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as Saved | null
    const valid = saved && Array.isArray(saved.items) && typeof saved.loaded === 'boolean' && Array.isArray(saved.queue)
    return valid ? saved : null
  } catch {
    return null
  }
}

/** Deletes the lists saved on this device, except the one of the family to keep. Stop their stores first. */
export function forgetLists(keptFamilyId?: string) {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(KEY) && key !== KEY + keptFamilyId) localStorage.removeItem(key)
    }
  } catch {
    // Storage is switched off: nothing was saved.
  }
}

function send(change: Change, family: string, signal: AbortSignal) {
  const { type, id, ...body } = change
  switch (type) {
    case 'add':
      return api('/items', { method: 'POST', body: { id, ...body }, family, signal })
    case 'check':
      return api(`/items/${id}`, { method: 'PATCH', body, family, signal })
    case 'delete':
      return api(`/items/${id}`, { method: 'DELETE', family, signal })
  }
}

/** No connection, or a session that ended or changed (src/app/session.tsx was told): reading would fail as well. */
const blocksReads = (error: unknown) => error instanceof ApiError && [0, 401, 409].includes(error.status)

const isSame = (a: Change, b: Change) => a.type === b.type && a.id === b.id && a.at === b.at

/**
 * The shopping list of one family on this device. A change shows at once, waits in a queue saved on the device and is
 * sent in order. A change is dropped from the queue only when the server answered, so it may be sent twice.
 */
export function createListStore(familyId: string) {
  const key = KEY + familyId
  let saved: Saved = load(key) ?? { items: [], loaded: false, queue: [] }
  /** False once writing failed: from then on the list lives in memory only. */
  let canSave = true
  let problem: Snapshot['problem'] = null
  let refused: Snapshot['refused'] = null
  let snapshot = makeSnapshot()

  const listeners = new Set<() => void>()
  let started = false
  /** How often each screen that shows the list wants it read. */
  const watchers = new Set<{ everyMs: number }>()
  let syncing = false
  /** The end of the last exchange. */
  let synced = Promise.resolve()
  let timer: ReturnType<typeof setTimeout> | undefined

  function makeSnapshot(): Snapshot {
    const { items, loaded, queue } = saved
    return { items: queue.reduce(apply, items), loaded, unsent: queue.length > 0, problem, refused }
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
    update((current) => ({ ...current, queue: [...current.queue, next] }))
    void sync()
  }

  /** Exchanges with the server start here, one at a time. */
  function sync() {
    if (started && !syncing) synced = exchange()
    return synced
  }

  /**
   * Sends what is waiting, then reads the list if it is on screen. Then plans the next time.
   * Never fails: `problem` tells how it went.
   */
  async function exchange() {
    clearTimeout(timer)
    syncing = true
    let result: Snapshot['problem'] = null
    try {
      while (started && (watchers.size > 0 || (saved.queue.length > 0 && !result))) {
        const next = result ? undefined : saved.queue[0]
        if (next) {
          try {
            await sendNext(next)
          } catch (error) {
            if (blocksReads(error)) throw error
            // The changes after this one wait too, but the list can still be read.
            result = 'unsent'
          }
        } else {
          const items = await api<Item[]>('/items', { family: familyId, signal: AbortSignal.timeout(TIMEOUT_MS) })
          if (!Array.isArray(items)) throw new ApiError(200, 'invalid_response')
          if (!started) return
          problem = result
          update(({ queue }) => ({ items, loaded: true, queue }))
          if (result || saved.queue.length === 0) break
        }
      }
    } catch (error) {
      result = error instanceof ApiError && error.status === 0 ? 'offline' : 'error'
    } finally {
      syncing = false
      plan()
    }
    if (problem !== result) {
      problem = result
      emit()
    }
  }

  async function sendNext(next: Change) {
    try {
      await send(next, familyId, AbortSignal.timeout(TIMEOUT_MS))
    } catch (error) {
      // Only a 400 of the Worker, which says why, will never change. Anything else is worth another try.
      if (!(error instanceof ApiError) || error.status !== 400 || error.code === 'invalid_response') throw error
      if (!started) return
      refused = error
      update((current) => ({ ...current, queue: current.queue.filter((other) => !isSame(other, next)) }))
      return
    }
    // Once stopped, what is saved stays as it is: the change is sent again the next time, which does no harm.
    if (!started) return
    update(({ items, loaded, queue }) => ({
      items: apply(items, next),
      loaded,
      queue: queue.filter((other) => !isSame(other, next)),
    }))
  }

  function plan() {
    clearTimeout(timer)
    const pace = saved.queue.length > 0 ? POLL_MS : Math.min(...[...watchers].map(({ everyMs }) => everyMs))
    if (started && pace < Infinity && document.visibilityState === 'visible') timer = setTimeout(() => void sync(), pace)
  }

  function onVisibility() {
    if (document.visibilityState === 'visible') void sync()
    else clearTimeout(timer)
  }
  const onOnline = () => void sync()

  const find = (id: string) => snapshot.items.find((item) => item.id === id)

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
    watch(everyMs = POLL_MS) {
      const watcher = { everyMs }
      watchers.add(watcher)
      void sync()
      return () => {
        watchers.delete(watcher)
        plan()
      }
    },

    /** Tries to send every waiting change of this phone now. False if some are left. */
    async flush() {
      update((current) => current)
      await sync()
      return saved.queue.length === 0
    },

    add(item: NewItem) {
      const id = crypto.randomUUID()
      change({ type: 'add', id, ...item, at: timeOf(undefined, serverNow()) })
      return id
    },
    check: (id: string, done: boolean) => change({ type: 'check', id, done, at: timeOf(find(id), serverNow()) }),
    remove: (id: string) => change({ type: 'delete', id, at: timeOf(find(id), serverNow()) }),
  }
}

export type ListStore = ReturnType<typeof createListStore>
