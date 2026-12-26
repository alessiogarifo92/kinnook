import type { Member } from '../lib/me.ts'

type Shown = Pick<Member, 'name' | 'color'>

/** First letter of a name; spreading keeps a character made of two code units whole. */
export const initial = (name: string) => [...name][0]?.toUpperCase() ?? ''

/** Colored circle with the initial. Color alone does not identify a member: always put the name next to it. */
export function MemberAvatar({ member }: { member: Shown }) {
  return (
    <span className="member-avatar" style={{ backgroundColor: member.color }} aria-hidden="true">
      {initial(member.name)}
    </span>
  )
}

type MemberChipProps = {
  member: Shown
  selected?: boolean
  /** Makes the chip a button, for forms that ask who. Group several in a `.chips`. */
  onToggle?: () => void
}

/** Avatar and name of a member, plain or selectable. */
export function MemberChip({ member, selected = false, onToggle }: MemberChipProps) {
  const content = (
    <>
      <MemberAvatar member={member} />
      <span className="chip-label">{member.name}</span>
    </>
  )
  if (!onToggle) return <span className="chip">{content}</span>
  return (
    <button type="button" className="chip" aria-pressed={selected} onClick={onToggle}>
      {content}
    </button>
  )
}
