import { useState } from 'react'
import { navigate } from '../../app/router.tsx'
import { useMe } from '../../app/session.tsx'
import { api, TIMEOUT_MS } from '../../lib/api.ts'
import { today } from '../../lib/dates.ts'
import { EventForm } from './EventForm.tsx'
import { dayPath } from './events.ts'

/** `day` is the one shown in the list, when it is not today. */
export function NewEvent({ day }: { day: string | undefined }) {
  const { family, member } = useMe()
  // One id for every try, so that an event whose answer was lost is not added twice.
  const [id] = useState(() => crypto.randomUUID())
  return (
    <EventForm
      title="Nuovo evento"
      back={day ? dayPath(day) : '/agenda'}
      initial={{ title: '', date: day ?? today(family.timezone), time: '', repeat: null, repeatUntil: null, memberIds: [member.id] }}
      onSave={async (input) => {
        const signal = AbortSignal.timeout(TIMEOUT_MS)
        await api('/events', { method: 'POST', body: { id, ...input }, family: family.id, signal })
        navigate(dayPath(input.date), { replace: true })
      }}
    />
  )
}
