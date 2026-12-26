import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

// jsdom has no matchMedia: tests run as in a browser tab, not as in the installed app.
window.matchMedia = () => ({ matches: false }) as MediaQueryList

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
  window.history.replaceState(null, '', '/')
})
