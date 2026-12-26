import { useId, type ReactNode } from 'react'

/** One question of a form, answered with the chips inside: `Choice` or `MemberChip`. */
export function Choices({ label, children }: { label: string; children: ReactNode }) {
  const id = useId()
  return (
    <div className="choices" role="group" aria-labelledby={id}>
      <p id={id}>{label}</p>
      <div className="chips">{children}</div>
    </div>
  )
}

export function Choice({ selected, onSelect, children }: { selected: boolean; onSelect: () => void; children: ReactNode }) {
  return (
    <button type="button" className="chip choice" aria-pressed={selected} onClick={onSelect}>
      {children}
    </button>
  )
}
