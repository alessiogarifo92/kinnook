import { useState } from 'react'
import { Frame, PrimaryButton, SecondaryButton } from '../../app/Frame.tsx'
import { MemberChip } from '../../app/Member.tsx'
import { NotFound } from '../../app/NotFound.tsx'
import { navigate } from '../../app/router.tsx'
import { useMe } from '../../app/session.tsx'
import { useAction } from '../../app/useAction.ts'
import { useApi } from '../../app/useApi.ts'
import { useChange } from '../../app/useChange.ts'
import { api, apiDelete, ApiError } from '../../lib/api.ts'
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
      return event.repeat ? <WhichToChange event={event} day={day} /> : <Change event={event} day={day} />
    case 'modifica/questa':
      return event.repeat ? <Change event={event} day={day} onlyThis /> : <NotFound />
    case 'modifica/tutte':
      return event.repeat ? <Change event={event} day={day} /> : <NotFound />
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

/** The form for every occurrence, or for `onlyThis` one, which then leaves its series. */
function Change({ event: opened, day, onlyThis = false }: EventProps & { onlyThis?: boolean }) {
  const all = `/events/${opened.id}`
  const one = `${all}/occurrences/${day}`
  const { current: event, warning, save } = useChange(opened, onlyThis ? one : all)
  // Somebody may have moved the event in the meantime, or stopped the series.
  const path = occurrencePath(event.id, event.repeat ? day : event.date)
  const leavesSeries = onlyThis && event.repeat !== null
  return (
    <EventForm
      key={event.version}
      title="Modifica evento"
      back={event.repeat ? `${path}/modifica` : path}
      canRepeat={!leavesSeries}
      warning={warning}
      initial={leavesSeries ? { ...event, date: day, repeat: null, repeatUntil: null } : event}
      onSave={async (body) => {
        await save(body, leavesSeries ? one : all)
        // The first day of a series may be months ago: only a new one is worth showing.
        const isSameSeries = !leavesSeries && event.repeat !== null && body.date === event.date
        navigate(dayPath(isSameSeries ? day : body.date), { replace: true })
      }}
    />
  )
}

function Delete({ event, day }: EventProps) {
  const { family } = useMe()
  const { busy, error, run } = useAction()
  /** Whether the event is no longer on this day. */
  const [missing, setMissing] = useState(false)
  const toDay = () => navigate(dayPath(day), { replace: true })
  const all = () =>
    void run(async () => {
      await apiDelete(`/events/${event.id}`, family.id)
      toDay()
    })
  const onlyThis = () =>
    void run(async () => {
      try {
        await api(`/events/${event.id}/occurrences/${day}`, { method: 'DELETE', family: family.id })
      } catch (e) {
        if (!(e instanceof ApiError && e.code === 'event_not_found')) throw e
        // Deleted by an earlier try whose answer was lost, or moved by somebody else: only the list can tell.
        setMissing(true)
        return
      }
      toDay()
    })

  if (missing) {
    return (
      <Frame title="Elimina evento" back={dayPath(day)} primary={<PrimaryButton onClick={toDay}>Vai all’agenda</PrimaryButton>}>
        <p role="alert">Questo evento non è più in questo giorno: forse è già stato eliminato, o qualcuno l’ha spostato. Controlla l’agenda.</p>
      </Frame>
    )
  }

  return (
    <Frame
      title="Elimina evento"
      back={occurrencePath(event.id, day)}
      error={error}
      primary={
        event.repeat ? (
          <PrimaryButton busy={busy} onClick={onlyThis}>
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
