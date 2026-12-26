/**
 * What an expense can be for, in the order of the form. `id` is what the database stores; the Worker imports this file to
 * refuse any other value, so keep it free of browser code.
 */
export const CATEGORIES = [
  { id: 'groceries', label: 'Alimentari' },
  { id: 'home', label: 'Casa e bollette' },
  { id: 'transport', label: 'Trasporti' },
  { id: 'health', label: 'Salute' },
  { id: 'school', label: 'Figli e scuola' },
  { id: 'leisure', label: 'Svago' },
  { id: 'other', label: 'Altro' },
] as const

export type CategoryId = (typeof CATEGORIES)[number]['id']
