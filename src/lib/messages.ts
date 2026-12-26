import { ApiError } from './api.ts'

const messages = new Map([
  ['offline', 'Sei senza connessione. Controlla la rete e riprova.'],
  ['signed_out', 'Questo telefono non è più collegato alla famiglia. Chiedi un nuovo link.'],
  ['too_many_attempts', 'Troppi tentativi. Riprova tra un quarto d’ora.'],
  ['invalid_name', 'Scrivi tutti i nomi, al massimo 40 lettere ciascuno.'],
  ['wrong_setup_secret', 'Il codice di attivazione non è giusto.'],
  ['setup_disabled', 'Il codice di attivazione non è configurato su questo sito.'],
  ['invite_not_found', 'Questo link non è valido. Controlla di averlo copiato tutto, o chiedine uno nuovo.'],
  ['invite_expired', 'Questo link è scaduto. Chiedine uno nuovo a chi è già in famiglia.'],
  ['invite_used', 'Questo link è già stato usato. Chiedine uno nuovo a chi è già in famiglia.'],
  ['member_not_found', 'Questa persona non è più in famiglia.'],
])

/** What to tell the user about a failed call. */
export function errorMessage(error: unknown) {
  return (error instanceof ApiError && messages.get(error.code)) || 'Qualcosa non ha funzionato. Riprova.'
}
