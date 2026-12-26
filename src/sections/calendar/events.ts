import { useApi } from '../../app/useApi.ts'
import { fullDate } from '../../lib/dates.ts'
import type { Me } from '../../lib/me.ts'

export type Repeat = 'daily' | 'weekly' | 'monthly' | 'yearly'

/** One day on which an event happens, as `GET /events` lists it. */
export type Occurrence = {
  eventId: string
  date: string
  title: string
  /** `HH:MM`, or null when it lasts all day. */
  time: string | null
  repeats: boolean
  memberIds: string[]
}

/** What `POST`, with an id, and `PUT`, with a version, take on `/events`. */
export type EventInput = {
  title: string
  /** The first day, when the event repeats. */
  date: string
  time: string | null
  repeat: Repeat | null
  repeatUntil: string | null
  memberIds: string[]
}

export type CalendarEvent = EventInput & {
  id: string
  /** Grows at every change (src/app/useChange.ts), except those of a single occurrence. */
  version: number
}

const REFRESH_MS = 60_000

/**
 * What happens between two days, both included (62 at most), in the order to show it, kept up to date while the app is
 * visible. For a single day pass it twice; `today(family.timezone)` in src/lib/dates.ts gives the current one.
 */
export function useOccurrences(from: string, to: string) {
  const { data, error, reload } = useApi<{ occurrences: Occurrence[] }>(`/events?from=${from}&to=${to}`, { everyMs: REFRESH_MS })
  return { occurrences: data?.occurrences, error, reload }
}

export const REPEATS: { value: Repeat | null; label: string }[] = [
  { value: null, label: 'Mai' },
  { value: 'daily', label: 'Ogni giorno' },
  { value: 'weekly', label: 'Ogni settimana' },
  { value: 'monthly', label: 'Ogni mese' },
  { value: 'yearly', label: 'Ogni anno' },
]

/** "Ogni settimana, fino al 1 marzo 2027" */
export function repeatLabel({ repeat, repeatUntil }: EventInput) {
  const label = REPEATS.find(({ value }) => value === repeat)!.label
  if (!repeatUntil) return label
  const to = /-(08|11)$/.test(repeatUntil) ? 'all’' : 'al '
  return `${label}, fino ${to}${fullDate(repeatUntil)}`
}

/** The people an event is for, in family order. Those who were removed are still named. */
export const peopleOf = (memberIds: string[], members: Me['members']) => members.filter(({ id }) => memberIds.includes(id))

/** Whether an event is for the whole family, which must be more than one person. */
export function isForAll(memberIds: string[], members: Me['members']) {
  const active = members.filter(({ removed }) => !removed)
  return active.length > 1 && active.every(({ id }) => memberIds.includes(id))
}

export const dayPath = (date: string) => `/agenda/${date}`
export const occurrencePath = (id: string, date: string) => `/agenda/evento/${id}/${date}`
