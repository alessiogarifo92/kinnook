import { NotFound } from '../../app/NotFound.tsx'
import { useMe } from '../../app/session.tsx'
import { useToday } from '../../app/useToday.ts'
import { isDate } from '../../lib/dates.ts'
import { Agenda } from './Agenda.tsx'
import { CalendarLink } from './CalendarLink.tsx'
import { EventPage } from './EventPage.tsx'
import { NewEvent } from './NewEvent.tsx'

/**
 * Pages under /agenda: the list from today or from `/<day>`, `/nuovo` and `/nuovo/<day>`, `/evento/<id>/<day>` with its
 * own sub-pages, and `/collega` for Google and Apple Calendar.
 */
export function Calendar({ segments }: { segments: string[] }) {
  const { family } = useMe()
  const today = useToday(family.timezone)
  const [first = today, second, third, ...rest] = segments

  if (isDate(first) && second === undefined) return <Agenda day={first} today={today} />
  if (first === 'nuovo' && third === undefined && (second === undefined || isDate(second))) return <NewEvent day={second} />
  if (first === 'collega' && second === undefined) return <CalendarLink />
  if (first === 'evento' && second !== undefined && third !== undefined && isDate(third)) {
    // Every page of a change has its own key, so that the event is read again when it opens.
    const step = rest[0] === 'modifica' ? rest.join('/') : ''
    return <EventPage key={`${second} ${third} ${step}`} id={second} day={third} segments={rest} />
  }
  return <NotFound />
}
