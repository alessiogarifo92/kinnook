import { BackIcon, ForwardIcon } from '../../app/icons.tsx'
import { navigate } from '../../app/router.tsx'
import { addDays, longDate, monthLabel, shortWeekday, startOfWeek } from '../../lib/dates.ts'
import { dayPath } from './events.ts'

/** The week of the chosen day. Moving between days does not fill the history: back leaves the calendar. */
export function WeekStrip({ day, today }: { day: string; today: string }) {
  const monday = startOfWeek(day)
  const show = (date: string) => navigate(dayPath(date), { replace: true })

  return (
    <div className="week">
      <div className="week-top">
        <button type="button" aria-label="Settimana prima" onClick={() => show(addDays(day, -7))}>
          <BackIcon />
        </button>
        <p aria-live="polite">{monthLabel(day)}</p>
        <button type="button" aria-label="Settimana dopo" onClick={() => show(addDays(day, 7))}>
          <ForwardIcon />
        </button>
      </div>
      <div className="week-days" role="group" aria-label="Giorni">
        {Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((date) => (
          <button
            key={date}
            type="button"
            aria-label={longDate(date)}
            aria-pressed={date === day}
            aria-current={date === today ? 'date' : undefined}
            onClick={() => show(date)}
          >
            <span>{shortWeekday(date)}</span>
            <b>{Number(date.slice(8))}</b>
          </button>
        ))}
      </div>
    </div>
  )
}
