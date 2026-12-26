import { Frame, PrimaryButton, SecondaryButton } from '../../app/Frame.tsx'
import { MemberChip } from '../../app/Member.tsx'
import { NotFound } from '../../app/NotFound.tsx'
import { navigate } from '../../app/router.tsx'
import { useMe } from '../../app/session.tsx'
import { useAction } from '../../app/useAction.ts'
import { useApi } from '../../app/useApi.ts'
import { api, ApiError } from '../../lib/api.ts'
import { longDate } from '../../lib/dates.ts'
import { errorMessage } from '../../lib/messages.ts'
import { EventForm } from './EventForm.tsx'
import { dayPath, occurrencePath, peopleOf, repeatLabel, type CalendarEvent } from './events.ts'

type Props = { id: string; day: string }

/**
 * An event on one of its days. Sub-pages: `/modifica`, which for a series asks first and leads to `/modifica/questa` or
 * `/modifica/tutte`, and `/elimina`.
 */
export function EventPage({ id, day, segments }: Props & { segments: string[] }) {
  const { data: event, error, reload } = useApi<CalendarEvent>(`/events/${id}/occurrences/${day}`)

  if (error !== undefined) {
    const gone = error instanceof ApiError && error.status === 404
    return (
      <Frame
        title="Evento"
        back={dayPath(day)}
        primary={
          gone ? (
            <PrimaryButton onClick={() => navigate('/agenda', { replace: true })}>Vai all’agenda</PrimaryButton>
          ) : (
            <PrimaryButton onClick={reload}>Riprova</PrimaryButton>
          )
        }
      >
        <p role="alert">{errorMessage(error)}</p>
      </Frame>
    )
  }
  if (!event) {
    return (
      <Frame title="Evento" back={dayPath(day)}>
        <p role="status">Un momento…</p>
      </Frame>
    )
  }

  switch (segments.join('/')) {
    case '':
      return <Details event={event} day={day} />
    case 'modifica':
      return event.repeat ? <WhichToChange event={event} day={day} /> : <ChangeAll event={event} day={day} />
    case 'modifica/questa':
      return event.repeat ? <ChangeOne event={event} day={day} /> : <NotFound />
    case 'modifica/tutte':
      return event.repeat ? <ChangeAll event={event} day={day} /> : <NotFound />
    case 'elimina':
      return <Delete event={event} day={day} />
    default:
      return <NotFound />
  }
}

type EventProps = { event: CalendarEvent; day: string }

const onlyThisDay = (day: string) => `Solo ${longDate(day).toLowerCase()}`
const ALL = 'Tutte le volte'

function Details({ event, day }: EventProps) {
  const { members } = useMe()
  const path = occurrencePath(event.id, day)
  return (
    <Frame title="Evento" back={dayPath(day)} primary={<PrimaryButton onClick={() => navigate(`${path}/modifica`)}>Modifica</PrimaryButton>}>
      <h2>{event.title}</h2>
      <p>
        {longDate(day)} {day.slice(0, 4)}, {event.time ? `ore ${event.time}` : 'tutto il giorno'}
      </p>
      {event.repeat && <p>{repeatLabel(event)}</p>}
      <div className="chips event-who">
        {peopleOf(event.memberIds, members).map((member) => (
          <MemberChip key={member.id} member={member} />
        ))}
      </div>
      <div className="actions">
        <SecondaryButton onClick={() => navigate(`${path}/elimina`)}>Elimina</SecondaryButton>
      </div>
    </Frame>
  )
}

function WhichToChange({ event, day }: EventProps) {
  const path = occurrencePath(event.id, day)
  return (
    <Frame
      title="Modifica evento"
      back={path}
      primary={<PrimaryButton onClick={() => navigate(`${path}/modifica/questa`)}>{onlyThisDay(day)}</PrimaryButton>}
    >
      <h2>Quale volta vuoi modificare?</h2>
      <p>“{event.title}” si ripete.</p>
      <div className="actions">
        <SecondaryButton onClick={() => navigate(`${path}/modifica/tutte`)}>{ALL}</SecondaryButton>
      </div>
    </Frame>
  )
}

function ChangeOne({ event, day }: EventProps) {
  const path = occurrencePath(event.id, day)
  return (
    <EventForm
      title="Modifica evento"
      back={`${path}/modifica`}
      canRepeat={false}
      initial={{ ...event, date: day, repeat: null, repeatUntil: null }}
      onSave={async (body) => {
        await api(`/events/${event.id}/occurrences/${day}`, { method: 'PUT', body })
        navigate(dayPath(body.date), { replace: true })
      }}
    />
  )
}

function ChangeAll({ event, day }: EventProps) {
  const path = occurrencePath(event.id, day)
  return (
    <EventForm
      title="Modifica evento"
      back={event.repeat ? `${path}/modifica` : path}
      initial={event}
      onSave={async (body) => {
        await api(`/events/${event.id}`, { method: 'PUT', body })
        // The first day of a series may be months ago: only a new one is worth showing.
        navigate(dayPath(body.date === event.date ? day : body.date), { replace: true })
      }}
    />
  )
}

function Delete({ event, day }: EventProps) {
  const { busy, error, run } = useAction()
  const remove = (path: string) =>
    void run(async () => {
      await api(path, { method: 'DELETE' })
      navigate(dayPath(day), { replace: true })
    })
  const all = () => remove(`/events/${event.id}`)

  return (
    <Frame
      title="Elimina evento"
      back={occurrencePath(event.id, day)}
      error={error}
      primary={
        event.repeat ? (
          <PrimaryButton busy={busy} onClick={() => remove(`/events/${event.id}/occurrences/${day}`)}>
            {onlyThisDay(day)}
          </PrimaryButton>
        ) : (
          <PrimaryButton busy={busy} onClick={all}>
            Sì, elimina
          </PrimaryButton>
        )
      }
    >
      <h2>Eliminare “{event.title}”?</h2>
      <p>Sparisce dall’agenda di tutta la famiglia.</p>
      {event.repeat && (
        <div className="actions">
          <SecondaryButton disabled={busy} onClick={all}>
            {ALL}
          </SecondaryButton>
        </div>
      )}
    </Frame>
  )
}
