import { PersonIcon } from './icons.tsx'

/** The avatar slot of every Frame. It shows a neutral figure until members exist (ticket #2). */
export function Avatar() {
  return (
    <span className="avatar">
      <PersonIcon />
    </span>
  )
}
