import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react'
import { useSession } from '../../app/session.tsx'
import { createListStore, forgetLists, type ListStore } from './store.ts'

const Context = createContext<ListStore | null>(null)

/** Keeps the list of the signed-in family above the screens, so that waiting changes are sent from any of them. */
export function ShoppingProvider({ children }: { children: ReactNode }) {
  const { session } = useSession()
  const familyId = session.status === 'in' ? session.me.family.id : null
  const store = useMemo(() => (familyId === null ? null : createListStore(familyId)), [familyId])

  useEffect(() => store?.start(), [store])

  // Like the saved `GET /me`, a list does not stay on a device that is not in its family any more.
  const signedOut = session.status === 'out'
  useEffect(() => {
    if (familyId !== null) forgetLists(familyId)
    else if (signedOut) forgetLists()
  }, [familyId, signedOut])

  return <Context value={store}>{children}</Context>
}

function useStore() {
  const store = useContext(Context)
  if (!store) throw new Error('The shopping list needs a signed-in member')
  return store
}

/** Whether changes are still to send, and `flush` to try now, for who is about to delete them from the phone. */
export function useUnsentChanges() {
  const store = useStore()
  const { unsent } = useSyncExternalStore(store.subscribe, store.getSnapshot)
  return { unsent, flush: store.flush }
}

/** The list, kept up to date while the calling screen is shown, and its actions. `everyMs` is for `watch` of the store. */
export function useShoppingList(everyMs?: number) {
  const store = useStore()
  useEffect(() => store.watch(everyMs), [store, everyMs])
  return { ...useSyncExternalStore(store.subscribe, store.getSnapshot), store }
}
