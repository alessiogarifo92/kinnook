import { useEffect, type ComponentProps, type ReactNode } from 'react'
import { Avatar } from './Avatar.tsx'
import { BackIcon } from './icons.tsx'
import { Link } from './router.tsx'

type FrameProps = {
  title: string
  /** Parent path; sub-pages only. */
  back?: string
  /** The one PrimaryButton of the screen, always visible at the bottom of the sheet. */
  primary?: ReactNode
  children?: ReactNode
}

/** Folder tab and paper sheet shared by every screen (DESIGN.md, "Frame"). App adds the color and the tab bar. */
export function Frame({ title, back, primary, children }: FrameProps) {
  useEffect(() => {
    document.title = `${title} · Kinnook`
  }, [title])

  return (
    <>
      <header className="frame-top">
        <div className="folder-tab">
          {back && (
            <Link className="back" href={back} aria-label="Indietro">
              <BackIcon />
            </Link>
          )}
          <h1>{title}</h1>
        </div>
        <Avatar />
      </header>
      <main className="sheet">
        <div className="sheet-content">{children}</div>
        {primary}
      </main>
    </>
  )
}

export function PrimaryButton(props: ComponentProps<'button'>) {
  return <button type="button" {...props} className="primary" />
}
