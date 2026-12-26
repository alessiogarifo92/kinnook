import { initial } from './Member.tsx'
import { Link } from './router.tsx'
import { useSession } from './session.tsx'

/** The avatar slot of every Frame: who uses this device, and the way to the family page. */
export function Avatar() {
  const { session } = useSession()
  if (session.status !== 'in') return null
  return (
    <Link className="avatar" href="/famiglia" aria-label="La tua famiglia">
      {initial(session.me.member.name)}
    </Link>
  )
}
