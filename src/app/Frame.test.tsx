import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { Frame, PrimaryButton } from './Frame.tsx'

it('shows the title, the content and the primary action', () => {
  render(<Frame title="Spesa" primary={<PrimaryButton>Aggiungi prodotto</PrimaryButton>}>6 da comprare</Frame>)
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Spesa')
  expect(screen.getByText('6 da comprare')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Aggiungi prodotto' }).getAttribute('type')).toBe('button')
  expect(document.title).toBe('Spesa · Kinnook')
})

it('has a back control only on sub-pages', () => {
  const { rerender } = render(<Frame title="Ricette" />)
  expect(screen.queryByRole('link', { name: 'Indietro' })).toBeNull()
  rerender(<Frame title="Pasta alla Norma" back="/ricette" />)
  expect(screen.getByRole('link', { name: 'Indietro' }).getAttribute('href')).toBe('/ricette')
})
