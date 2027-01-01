import { NotFound } from '../app/NotFound.tsx'
import { useHash } from '../app/router.tsx'
import { useMe } from '../app/session.tsx'
import { readInviteToken } from '../lib/invite.ts'
import { MemberPage } from './MemberPage.tsx'
import { Members } from './Members.tsx'
import { ShareApp } from './ShareApp.tsx'
import { ShareLink } from './ShareLink.tsx'

/**
 * Pages under /famiglia: the members, `/<id>` for one of them, the fresh links at `/invito#<token>` and
 * `/<id>/link#<token>`, and `/condividi` to share the app itself.
 */
export function Family({ segments }: { segments: string[] }) {
  const { members } = useMe()
  const token = readInviteToken(useHash())
  const [first, second, ...rest] = segments

  if (first === undefined) return <Members />
  if (first === 'invito' && second === undefined && token) return <ShareLink token={token} back="/famiglia" />

  if (first === 'condividi' && second === undefined) return <ShareApp />

  const member = members.find(({ id, removed }) => id === first && !removed)
  if (member && second === undefined) return <MemberPage key={member.id} member={member} />
  if (member && second === 'link' && rest.length === 0 && token) {
    return <ShareLink token={token} back={`/famiglia/${member.id}`} memberName={member.name} />
  }
  return <NotFound />
}
