import { ApiError } from './api.ts'

const messages = new Map([
  ['offline', 'Sei senza connessione. Controlla la rete e riprova.'],
  ['signed_out', 'Questo telefono non è più collegato alla famiglia. Per rientrare chiedi un nuovo link a chi ne fa parte.'],
  ['too_many_attempts', 'Troppi tentativi. Riprova tra un quarto d’ora.'],
  ['invalid_name', 'Scrivi tutti i nomi, al massimo 40 lettere ciascuno.'],
  ['invalid_item_name', 'Scrivi il nome del prodotto, al massimo 80 lettere.'],
  ['invalid_quantity', 'Scrivi una quantità più corta, al massimo 30 lettere.'],
  ['wrong_setup_secret', 'Il codice di attivazione non è giusto.'],
  ['setup_disabled', 'Il codice di attivazione non è configurato su questo sito.'],
  ['wrong_recovery_secret', 'Il codice di recupero non è giusto.'],
  ['recovery_disabled', 'Il codice di recupero non è configurato su questo sito.'],
  ['invite_not_found', 'Questo link non è valido. Controlla di averlo copiato tutto, o chiedine uno nuovo.'],
  ['invite_expired', 'Questo link è scaduto. Chiedine uno nuovo a chi è già in famiglia.'],
  ['invite_used', 'Questo link è già stato usato. Se eri tu, chiedi in famiglia un link per rientrare; altrimenti un nuovo invito.'],
  ['member_not_found', 'Questa persona non è più in famiglia.'],
  ['invalid_title', 'Scrivi che cosa c’è da fare, al massimo 100 lettere.'],
  ['invalid_date', 'Scegli un giorno valido.'],
  ['invalid_time', 'Scegli l’ora, oppure “Tutto il giorno”.'],
  ['invalid_repeat_end', 'La fine non può venire prima del primo giorno.'],
  ['no_members', 'Scegli almeno una persona.'],
  ['event_not_found', 'Questo evento non c’è più.'],
  ['event_changed', 'Intanto qualcuno ha cambiato questo evento, e la tua modifica non è stata salvata. Qui lo vedi com’è adesso: se serve, cambialo di nuovo.'],
  ['event_already_saved', 'Questo evento era già stato salvato, e poi qualcuno l’ha cambiato. Quello che hai scritto qui non è stato salvato: per correggerlo, aprilo dall’agenda.'],
  ['invalid_amount', 'Scrivi quanto è costato, per esempio 12,50.'],
  ['invalid_expense_title', 'Scrivi che cosa avete pagato, al massimo 100 lettere.'],
  ['invalid_shares', 'Le parti di ciascuno devono fare il totale della spesa.'],
  ['expense_not_found', 'Questa spesa non c’è più.'],
  ['expense_changed', 'Intanto qualcuno ha cambiato questa spesa, e la tua modifica non è stata salvata. Qui la vedi com’è adesso: se serve, cambiala di nuovo.'],
  ['expense_already_saved', 'Questa spesa era già stata salvata, e poi qualcuno l’ha cambiata. Quello che hai scritto qui non è stato salvato: per correggerla, aprila dai conti.'],
  ['invalid_recipe_title', 'Scrivi il nome della ricetta, al massimo 80 lettere.'],
  ['invalid_servings', 'Scrivi per quante persone è, da 1 a 99.'],
  ['invalid_ingredient', 'Scrivi il nome di ogni ingrediente, al massimo 80 lettere.'],
  ['too_many_ingredients', 'Gli ingredienti possono essere al massimo 50.'],
  ['invalid_steps', 'Accorcia “Come si fa”: al massimo 5000 lettere.'],
  ['recipe_not_found', 'Questa ricetta non c’è più.'],
  ['recipe_changed', 'Intanto qualcuno ha cambiato questa ricetta, e la tua modifica non è stata salvata. Qui la vedi com’è adesso: se serve, cambiala di nuovo.'],
  ['recipe_already_saved', 'Questa ricetta era già stata salvata, e poi qualcuno l’ha cambiata. Quello che hai scritto qui non è stato salvato: per correggerla, aprila dalle ricette.'],
  ['no_ingredients', 'Scegli almeno un ingrediente.'],
  ['debt_changed', 'Intanto il debito è cambiato. Controlla quanto manca adesso.'],
])

/** What to tell the user about a failed call. */
export function errorMessage(error: unknown) {
  return (error instanceof ApiError && messages.get(error.code)) || 'Qualcosa non ha funzionato. Riprova.'
}
