import type { ComponentType } from 'react'
import { Calendar } from '../sections/calendar/Calendar.tsx'
import { Expenses } from '../sections/expenses/Expenses.tsx'
import { Recipes } from '../sections/recipes/Recipes.tsx'
import { Shopping } from '../sections/shopping/Shopping.tsx'
import { Today } from '../sections/today/Today.tsx'
import { BagIcon, CalendarIcon, EuroIcon, HomeIcon, PotIcon } from './icons.tsx'

export type Section = {
  /** Folder name in src/sections and color name in tokens.css. */
  id: 'today' | 'calendar' | 'shopping' | 'expenses' | 'recipes'
  path: string
  label: string
  Icon: ComponentType
  /** Renders every page under `path`; `segments` are the path parts after it (`/ricette/abc` gives `['abc']`). */
  Screen: ComponentType<{ segments: string[] }>
}

export const sections: Section[] = [
  { id: 'today', path: '/', label: 'Oggi', Icon: HomeIcon, Screen: Today },
  { id: 'calendar', path: '/agenda', label: 'Agenda', Icon: CalendarIcon, Screen: Calendar },
  { id: 'shopping', path: '/spesa', label: 'Spesa', Icon: BagIcon, Screen: Shopping },
  { id: 'expenses', path: '/conti', label: 'Conti', Icon: EuroIcon, Screen: Expenses },
  { id: 'recipes', path: '/ricette', label: 'Ricette', Icon: PotIcon, Screen: Recipes },
]
