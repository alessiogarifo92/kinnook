import { useEffect, useRef } from 'react'
import { NotFound } from './NotFound.tsx'
import { usePath } from './router.tsx'
import { sections } from './sections.ts'
import { TabBar } from './TabBar.tsx'

export function App() {
  const [first = '', ...segments] = usePath().split('/').filter(Boolean)
  const section = sections.find(({ path }) => path === `/${first}`)
  const id = section?.id ?? 'today'

  // The browser and the Android status bar follow the section color, which only tokens.css defines.
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const color = getComputedStyle(root.current!).getPropertyValue('--section')
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color)
  }, [id])

  return (
    <div className="app" data-section={id} ref={root}>
      {section ? <section.Screen segments={segments} /> : <NotFound />}
      <TabBar current={section} />
    </div>
  )
}
