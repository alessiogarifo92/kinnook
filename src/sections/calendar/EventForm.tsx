import { useState, type SubmitEvent } from 'react'
import { Choice, Choices } from '../../app/Choices.tsx'
import { Field } from '../../app/Field.tsx'
import { Frame, PrimaryButton } from '../../app/Frame.tsx'
import { MemberChip } from '../../app/Member.tsx'
import { useMe } from '../../app/session.tsx'
import { useAction } from '../../app/useAction.ts'
import { addDays, today } from '../../lib/dates.ts'
import { UNKNOWN } from '../../lib/me.ts'
import { REPEATS, type EventInput } from './events.ts'

type EventFormProps = {
  title: string
  back: string
  initial: EventInput
  /** Without it the event cannot repeat: one occurrence that leaves its series. */
  canRepeat?: boolean
  /** Why the form started again, until something else goes wrong. */
  warning?: string | null
  onSave: (input: EventInput) => Promise<void>
}

/** What, when, who. The server checks the answers. */
export function EventForm({ title, back, initial, canRepeat = true, warning, onSave }: EventFormProps) {
  const { family, members } = useMe()
  const { busy, error, run } = useAction()
  const [name, setName] = useState(initial.title)
  const [date, setDate] = useState(initial.date)
  const [choosing, setChoosing] = useState(false)
  const [allDay, setAllDay] = useState(initial.time === null)
  const [time, setTime] = useState(initial.time ?? '')
  const [repeat, setRepeat] = useState(initial.repeat)
  const [until, setUntil] = useState(initial.repeatUntil ?? '')
  const [who, setWho] = useState(initial.memberIds)

  const now = today(family.timezone)
  const presets = [
    { label: 'Oggi', value: now },
    { label: 'Domani', value: addDays(now, 1) },
  ]
  const preset = choosing ? undefined : presets.find(({ value }) => value === date)

  // For a series the date is its first day, often in the past: "today" would suggest the day on screen.
  const isSeries = initial.repeat !== null
  // As in updateEvent in worker/events.ts.
  const losesCancelled =
    isSeries && repeat !== null && (repeat !== initial.repeat || (date !== initial.date && repeat !== 'daily' && repeat !== 'weekly'))

  const people = [
    // A member may be removed while the form is open.
    ...members.filter(({ removed }) => !removed),
    // Who joined after this phone last read the family stays in the event.
    ...initial.memberIds.filter((id) => !members.some((member) => member.id === id)).map((id) => ({ id, ...UNKNOWN })),
  ]
  const toggle = (id: string) => setWho((ids) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]))

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    void run(() =>
      onSave({
        title: name,
        date,
        time: allDay ? null : time,
        repeat,
        repeatUntil: repeat && until !== '' ? until : null,
        memberIds: people.map(({ id }) => id).filter((id) => who.includes(id)),
      }),
    )
  }

  return (
    <Frame
      title={title}
      back={back}
      error={error ?? warning ?? null}
      primary={
        <PrimaryButton type="submit" form="event" busy={busy}>
          Salva evento
        </PrimaryButton>
      }
    >
      <form id="event" onSubmit={submit}>
        <Field label="Cosa" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />

        {!isSeries && (
          <Choices label="Quando">
            {presets.map(({ label, value }) => (
              <Choice
                key={label}
                selected={preset?.value === value}
                onSelect={() => {
                  setDate(value)
                  setChoosing(false)
                }}
              >
                {label}
              </Choice>
            ))}
            <Choice selected={!preset} onSelect={() => setChoosing(true)}>
              Scegli
            </Choice>
          </Choices>
        )}
        {(isSeries || !preset) && (
          <Field label={repeat ? 'Primo giorno' : 'Giorno'} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        )}
        <label className="check">
          <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
          Tutto il giorno
        </label>
        {!allDay && <Field label="Ora" type="time" value={time} onChange={(e) => setTime(e.target.value)} />}

        {canRepeat && (
          <Choices label="Si ripete">
            {REPEATS.map(({ value, label }) => (
              <Choice key={label} selected={repeat === value} onSelect={() => setRepeat(value)}>
                {label}
              </Choice>
            ))}
          </Choices>
        )}
        {repeat === 'monthly' && Number(date.slice(8)) > 28 && (
          <p className="hint">Salta i mesi che non hanno il giorno {date.slice(8)}.</p>
        )}
        {repeat === 'yearly' && date.endsWith('-02-29') && <p className="hint">Compare solo negli anni con il 29 febbraio.</p>}
        {losesCancelled && (
          <p className="hint">Con questa modifica, le volte che avevi eliminato o cambiato una per una tornano in agenda.</p>
        )}
        {repeat && <Field label="Fino al (facoltativo)" type="date" value={until} onChange={(e) => setUntil(e.target.value)} />}

        <Choices label="Chi">
          {people.map((member) => (
            <MemberChip key={member.id} member={member} selected={who.includes(member.id)} onToggle={() => toggle(member.id)} />
          ))}
        </Choices>
      </form>
    </Frame>
  )
}
