import { Link } from './router.tsx'
import { sections, type Section } from './sections.ts'

export function TabBar({ current }: { current: Section | undefined }) {
  return (
    <nav className="tab-bar" aria-label="Sezioni">
      {sections.map((section) => (
        <Link key={section.id} href={section.path} aria-current={section === current ? 'page' : undefined}>
          <section.Icon />
          {section.label}
        </Link>
      ))}
    </nav>
  )
}
