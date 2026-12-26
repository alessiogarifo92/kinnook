import { useSyncExternalStore, type ComponentProps } from 'react'
import { isUpdateReady, loadPage } from '../lib/update.ts'

const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('popstate', listener)
  window.addEventListener('hashchange', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('popstate', listener)
    window.removeEventListener('hashchange', listener)
  }
}

export function usePath() {
  return useSyncExternalStore(subscribe, () => window.location.pathname)
}

/** The fragment of the address, without `#`. */
export function useHash() {
  return useSyncExternalStore(subscribe, () => window.location.hash.slice(1))
}

/**
 * `replace` drops the current page from the history, for pages that make no sense once left. When a new version of the app
 * is ready the page is loaded again, which starts it.
 */
export function navigate(path: string, { replace = false } = {}) {
  if (path === window.location.pathname + window.location.hash) return
  if (isUpdateReady()) return loadPage(path, replace)
  if (replace) window.history.replaceState(null, '', path)
  else window.history.pushState(null, '', path)
  listeners.forEach((listener) => listener())
}

export function Link({ href, ...props }: ComponentProps<'a'> & { href: string }) {
  return (
    <a
      {...props}
      href={href}
      onClick={(e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
        e.preventDefault()
        navigate(href)
      }}
    />
  )
}
