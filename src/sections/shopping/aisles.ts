/**
 * The aisles an item can be in, in the order of the list. `id` is what the database stores; the Worker imports this file
 * to refuse any other value, so keep it free of browser code.
 */
export const AISLES = [
  { id: 'produce', label: 'Frutta e verdura' },
  { id: 'bakery', label: 'Panetteria' },
  { id: 'meat_fish', label: 'Carne e pesce' },
  { id: 'dairy_eggs', label: 'Latte e uova' },
  { id: 'pantry', label: 'Dispensa' },
  { id: 'frozen', label: 'Surgelati' },
  { id: 'drinks', label: 'Bevande' },
  { id: 'household', label: 'Casa e pulizia' },
  { id: 'personal_care', label: 'Igiene' },
] as const

export type AisleId = (typeof AISLES)[number]['id']
