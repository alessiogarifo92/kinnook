import { navigate } from '../../app/router.tsx'
import { useMe } from '../../app/session.tsx'
import { api } from '../../lib/api.ts'
import { today } from '../../lib/dates.ts'
import { EventForm } from './EventForm.tsx'
import { dayPath } from './events.ts'

/** `day` is the one shown in the list, when it is not today. */
export function NewEvent({ day }: { day: string | undefined }) {
  const { family, member } = useMe()
  return (
    <EventForm
      title="Nuovo evento"
      back={day ? dayPath(day) : '/agenda'}
      initial={{ title: '', date: day ?? today(family.timezone), time: '', repeat: null, repeatUntil: null, memberIds: [member.id] }}
      onSave={async (body) => {
        await api('/events', { method: 'POST', body, family: family.id })
        navigate(dayPath(body.date), { replace: true })
      }}
    />
  )
}
