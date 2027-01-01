import { useEffect, useRef } from 'react'
import { CreateFamily } from '../family/CreateFamily.tsx'
import { Family } from '../family/Family.tsx'
import { Join } from '../family/Join.tsx'
import { Recovery } from '../family/Recovery.tsx'
import { Welcome } from '../family/Welcome.tsx'
import { ShoppingProvider } from '../sections/shopping/ShoppingProvider.tsx'
import { errorMessage } from '../lib/messages.ts'
import { Frame, PrimaryButton } from './Frame.tsx'
import { NotFound } from './NotFound.tsx'
import { usePath } from './router.tsx'
import { sections } from './sections.ts'
import { SessionProvider, useSession } from './session.tsx'
import { TabBar } from './TabBar.tsx'
import { useAction } from './useAction.ts'

export function App() {
  return (
    <SessionProvider>
      <ShoppingProvider>
        <Shell />
      </ShoppingProvider>
    </SessionProvider>
  )
}

function Shell() {
  const [first = '', ...segments] = usePath().split('/').filter(Boolean)
  const section = sections.find(({ path }) => path === `/${first}`)
  const { session } = useSession()

  // The browser and the Android status bar follow the section color, which only tokens.css defines.
  const root = useRef<HTMLDivElement>(null)
  const isPublic = first === 'entra' || first === 'recupero'
  // The QR code to show to somebody has the whole screen (ShareApp).
  const fullScreen = first === 'famiglia' && segments.join('/') === 'condividi'
  const withTabs = !isPublic && !fullScreen && (session.status === 'in' || session.status === 'loading')
  const id = (withTabs && section?.id) || 'today'
  useEffect(() => {
    const color = getComputedStyle(root.current!).getPropertyValue('--section')
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color)
  }, [id])

  function screen() {
    if (first === 'entra') return <Join />
    if (first === 'recupero') return <Recovery />
    switch (session.status) {
      case 'loading':
        return (
          <Frame title={section?.label ?? 'Kinnook'}>
            <p role="status">Un momento…</p>
          </Frame>
        )
      case 'error':
        return <Unavailable error={session.error} />
      case 'out':
        return first === 'crea-famiglia' ? <CreateFamily /> : <Welcome ended={session.ended} />
      case 'in':
        if (first === 'famiglia') return <Family segments={segments} />
        // Another family starts over: what is on screen or half typed belongs to the one this device left.
        return section ? <section.Screen key={session.me.family.id} segments={segments} /> : <NotFound />
    }
  }

  return (
    <div className="app" data-section={id} ref={root}>
      {screen()}
      {withTabs && <TabBar current={section} />}
    </div>
  )
}

/** Nothing can be shown until the first `GET /me` succeeds. */
function Unavailable({ error }: { error: unknown }) {
  const { refresh } = useSession()
  const { busy, run } = useAction()
  return (
    <Frame title="Kinnook" primary={<PrimaryButton busy={busy} onClick={() => void run(async () => void (await refresh()))}>Riprova</PrimaryButton>}>
      <p role="alert">{errorMessage(error)}</p>
    </Frame>
  )
}
