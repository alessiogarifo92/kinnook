import { Frame, PrimaryButton, SecondaryButton } from '../../app/Frame.tsx'
import { Link, navigate } from '../../app/router.tsx'
import { useMe } from '../../app/session.tsx'
import { addDays, dayLabel, longDate, startOfWeek } from '../../lib/dates.ts'
import { errorMessage } from '../../lib/messages.ts'
import { isForAll, occurrencePath, peopleOf, useOccurrences, type Occurrence } from './events.ts'
import { WeekStrip } from './WeekStrip.tsx'

/** The chosen day and, of the six after it, those with events. */
export function Agenda({ day, today }: { day: string; today: string }) {
  const monday = startOfWeek(day)
  // Two weeks, so that every day of the strip already has its list.
  const { occurrences, error, reload } = useOccurrences(monday, addDays(monday, 13))

  return (
    <Frame
      title="Agenda"
      primary={
        <PrimaryButton onClick={() => navigate(day === today ? '/agenda/nuovo' : `/agenda/nuovo/${day}`)}>Aggiungi evento</PrimaryButton>
      }
    >
      <WeekStrip day={day} today={today} />
      {occurrences && <Days day={day} occurrences={occurrences} />}
      {!occurrences && !error && <p role="status">Un momento…</p>}
      {error !== undefined && (
        <>
          <p role="alert">{errorMessage(error)}</p>
          <div className="actions">
            <SecondaryButton onClick={reload}>Riprova</SecondaryButton>
          </div>
        </>
      )}
      <div className="actions">
        <SecondaryButton onClick={() => navigate('/agenda/collega')}>Collega Google o Apple Calendar</SecondaryButton>
      </div>
    </Frame>
  )
}

function Days({ day, occurrences }: { day: string; occurrences: Occurrence[] }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(day, i))
    .map((date) => ({ date, events: occurrences.filter((occurrence) => occurrence.date === date) }))
    .filter(({ date, events }) => date === day || events.length > 0)

  return days.map(({ date, events }) => (
    <section key={date}>
      {/* The month is above the strip; only a day of the next one repeats it. */}
      <h2>{date.slice(0, 7) === day.slice(0, 7) ? dayLabel(date) : longDate(date)}</h2>
      {events.length === 0 ? (
        <p>Nessun impegno.</p>
      ) : (
        <ul className="rows">
          {events.map((event) => (
            <li key={event.eventId}>
              <EventRow event={event} />
            </li>
          ))}
        </ul>
      )}
    </section>
  ))
}

/** An event with its time and people, which leads to its page. */
export function EventRow({ event }: { event: Occurrence }) {
  const { members } = useMe()
  return (
    <Link className="row event-row" href={occurrencePath(event.eventId, event.date)}>
      {event.time ? <b>{event.time}</b> : <b className="all-day">Tutto il giorno</b>}
      <span className="row-label">{event.title}</span>
      <span className="event-people">
        {isForAll(event.memberIds, members)
          ? 'Tutti'
          : peopleOf(event.memberIds, members).map((member, i) => (
              <span key={member.id} style={{ color: member.color }}>
                {i > 0 && ', '}
                {member.name}
              </span>
            ))}
      </span>
    </Link>
  )
}
