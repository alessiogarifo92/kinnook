import '@fontsource/atkinson-hyperlegible/400.css'
import '@fontsource/atkinson-hyperlegible/700.css'
import '@fontsource/gabarito/700.css'
import '@fontsource/gabarito/800.css'
import './styles/tokens.css'
import './styles/base.css'
import './styles/frame.css'
import './styles/controls.css'
import './styles/calendar.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App.tsx'
import { resumePath } from './family/pending.ts'
import { startServiceWorker } from './lib/update.ts'

// Only the build has one.
if (import.meta.env.PROD) startServiceWorker()

const resumed = resumePath(window.location.pathname)
if (resumed) window.history.replaceState(null, '', resumed)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
