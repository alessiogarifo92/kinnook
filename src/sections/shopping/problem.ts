import { errorMessage } from '../../lib/messages.ts'
import type { Snapshot } from './store.ts'

/** What to say next to the primary button about the exchange with the server; null when all is well. */
export function problemMessage(problem: Snapshot['problem'], refused: Snapshot['refused']) {
  if (refused) return errorMessage(refused)
  if (problem === 'offline') return 'Sei senza connessione. Continua pure: le modifiche partono appena torna la rete.'
  if (problem === 'error') return 'La lista non si aggiorna. Riprovo da solo ogni pochi secondi.'
  if (problem === 'unsent') return 'Le tue ultime modifiche non sono ancora partite. Riprovo da solo ogni pochi secondi.'
  return null
}
