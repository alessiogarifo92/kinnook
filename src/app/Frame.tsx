import { useEffect, type ComponentProps, type ReactNode } from 'react'
import { Avatar } from './Avatar.tsx'
import { AlertIcon, BackIcon } from './icons.tsx'
import { Link } from './router.tsx'

type FrameProps = {
  title: string
  /** Parent path; sub-pages only. */
  back?: string
  /** The one PrimaryButton of the screen, always visible at the bottom of the sheet. */
  primary?: ReactNode
  /** What went wrong with the last action, shown next to the primary button so it is never scrolled away. */
  error?: string | null
  children?: ReactNode
}

/** Folder tab and paper sheet shared by every screen (DESIGN.md, "Frame"). App adds the color and the tab bar. */
export function Frame({ title, back, primary, error, children }: FrameProps) {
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
        {error && (
          <p className="frame-error" role="alert">
            <AlertIcon />
            {error}
          </p>
        )}
        {primary}
      </main>
    </>
  )
}

type ButtonProps = ComponentProps<'button'> & {
  /** While its action runs: the button cannot be pressed again and says to wait. */
  busy?: boolean
}

export function PrimaryButton({ busy = false, ...props }: ButtonProps) {
  return (
    <button type="button" {...props} disabled={busy || props.disabled} className="primary">
      {busy ? 'Un momento…' : props.children}
    </button>
  )
}

/** Any other action of a screen; it goes inside the sheet content. */
export function SecondaryButton(props: ComponentProps<'button'>) {
  return <button type="button" {...props} className="secondary" />
}

/** An action that is seldom wanted, below the others: only its text. */
export function QuietButton(props: ComponentProps<'button'>) {
  return <button type="button" {...props} className="quiet" />
}
