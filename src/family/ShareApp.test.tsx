import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../app/App.tsx'
import { me, offline, signedOut, stubApi } from '../test/api.ts'

const url = `${window.location.origin}/`
const button = (name: string) => screen.queryByRole('button', { name })
const tap = (name: string) => fireEvent.click(button(name)!)
const writeText = vi.fn<(text: string) => Promise<void>>()

/** Opens the page on a phone with this share sheet, or without one. */
async function open(share?: () => Promise<void>) {
  vi.stubGlobal('navigator', { userAgent: '', clipboard: { writeText }, ...(share && { share }) })
  stubApi({ 'GET /me': me })
  window.history.replaceState(null, '', '/famiglia/condividi')
  render(<App />)
  await screen.findByRole('img', { name: /Codice QR/ })
}

beforeEach(() => void writeText.mockReset().mockResolvedValue())

describe('sharing the app', () => {
  it('opens from the family page on the whole screen, and closes back to it', async () => {
    stubApi({ 'GET /me': me })
    window.history.replaceState(null, '', '/famiglia')
    render(<App />)
    fireEvent.click(await screen.findByRole('link', { name: /Condividi Kinnook/ }))
    expect(window.location.pathname).toBe('/famiglia/condividi')
    expect(document.title).toBe('Condividi Kinnook')
    expect(screen.getByRole('img', { name: /Codice QR/ })).toBeTruthy()
    expect(screen.queryByRole('navigation')).toBeNull()

    fireEvent.click(screen.getByRole('link', { name: 'Chiudi' }))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Famiglia')
    expect(screen.getByRole('navigation')).toBeTruthy()
  })

  it('hands only the address of the app to the share sheet', async () => {
    const share = vi.fn(async () => {})
    await open(share)
    tap('Condividi')
    expect(share).toHaveBeenCalledExactlyOnceWith({ title: 'Kinnook', text: expect.not.stringMatching(/Rossi|Marta|http/), url })
    expect(writeText).not.toHaveBeenCalled()
  })

  it('copies the link', async () => {
    await open(async () => {})
    tap('Copia link')
    expect(await screen.findByText('Link copiato.')).toBeTruthy()
    expect(writeText).toHaveBeenCalledExactlyOnceWith(url)
  })

  it('offers only the copy without a share sheet', async () => {
    await open()
    expect(button('Condividi')).toBeNull()
    tap('Copia link')
    expect(await screen.findByText('Link copiato.')).toBeTruthy()
  })

  it('says nothing when the share sheet is closed', async () => {
    const share = vi.fn(() => Promise.reject(new DOMException('closed', 'AbortError')))
    await open(share)
    tap('Condividi')
    await vi.waitFor(() => expect(share).toHaveBeenCalled())
    await Promise.resolve()
    expect(writeText).not.toHaveBeenCalled()
    expect(screen.getByRole('status').textContent).toBe('')
  })

  it('copies when the share sheet fails', async () => {
    await open(() => Promise.reject(new DOMException('refused', 'NotAllowedError')))
    tap('Condividi')
    expect(await screen.findByText('Link copiato.')).toBeTruthy()
  })

  it('shows the whole address when the copy is refused, until a copy works', async () => {
    writeText.mockRejectedValueOnce(new Error('denied'))
    await open()
    expect(screen.queryByText(window.location.origin)).toBeNull()
    tap('Copia link')
    expect(await screen.findByText(/Seleziona l’indirizzo/)).toBeTruthy()
    expect(screen.getByText(window.location.origin)).toBeTruthy()
    tap('Copia link')
    expect(await screen.findByText('Link copiato.')).toBeTruthy()
    expect(screen.queryByText(window.location.origin)).toBeNull()
  })

  it('shows the whole address where there is no clipboard at all', async () => {
    await open()
    vi.stubGlobal('navigator', { userAgent: '' })
    tap('Copia link')
    expect(await screen.findByText(window.location.origin)).toBeTruthy()
  })

  it.each([
    ['signed out', '/famiglia/condividi', signedOut, 'Kinnook'],
    ['a longer address', '/famiglia/condividi/altro', me, 'Pagina non trovata'],
    ['no connection', '/famiglia/condividi', offline, 'Kinnook'],
  ])('%s: there is no code', async (_, path, answer, title) => {
    stubApi({ 'GET /me': answer })
    window.history.replaceState(null, '', path)
    render(<App />)
    await vi.waitFor(() => expect(screen.queryByText('Un momento…')).toBeNull())
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(title)
    expect(screen.queryAllByRole('img', { name: /Codice QR/ })).toHaveLength(0)
  })
})
