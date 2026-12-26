import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { luca } from '../test/api.ts'
import { MemberAvatar, MemberChip } from './Member.tsx'

it('shows the color of a member always with the name', () => {
  const { container } = render(<MemberChip member={luca} />)
  expect(container.textContent).toBe('LLuca')
  expect(container.querySelector<HTMLElement>('.member-avatar')!.style.backgroundColor).toBe('rgb(29, 107, 79)')
  expect(screen.queryByRole('button')).toBeNull()
})

it('is a toggle when it can be chosen', () => {
  const onToggle = vi.fn()
  render(<MemberChip member={luca} selected onToggle={onToggle} />)
  const chip = screen.getByRole('button', { name: 'Luca', pressed: true })
  fireEvent.click(chip)
  expect(onToggle).toHaveBeenCalledOnce()
})

it('keeps a whole emoji as the initial', () => {
  const { container } = render(<MemberAvatar member={{ ...luca, name: '\u{1F98A} volpe' }} />)
  expect(container.textContent).toBe('\u{1F98A}')
})
