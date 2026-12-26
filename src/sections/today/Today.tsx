import { Frame, PrimaryButton, SecondaryButton } from '../../app/Frame.tsx'
import { Link, navigate } from '../../app/router.tsx'
import { useMe } from '../../app/session.tsx'
import { useToday } from '../../app/useToday.ts'
import { ApiError } from '../../lib/api.ts'
import { dayNumber, longDate } from '../../lib/dates.ts'
import { errorMessage } from '../../lib/messages.ts'
import { EventRow } from '../calendar/Agenda.tsx'
import { useOccurrences } from '../calendar/events.ts'
import { debtText, transfersOf, useBalances } from '../expenses/expenses.ts'
import { recipePath, useRecipes } from '../recipes/recipes.ts'
import { useShoppingList } from '../shopping/ShoppingProvider.tsx'
import './today.css'

/** This screen only counts what is to buy: it does not need the pace of the list, which costs reads of the database. */
const ITEMS_REFRESH_MS = 60_000

/** The events of today, then what to buy, the member's own balance and a recipe. Each part shows as soon as it is there. */
export function Today() {
  const me = useMe()
  const today = useToday(me.family.timezone)
  const events = useOccurrences(today, today)
  const items = useItemsToBuy()
  const balances = useBalances()
  const recipes = useRecipes()

  const own = balances.data && transfersOf(me.member.id, balances.data.transfers)
  // Another one every day, the same for the whole family.
  const recipe = recipes.data?.[dayNumber(today) % recipes.data.length]

  const reminders = [items, balances, recipes]
  const waiting = reminders.some(({ data, error }) => data === undefined && error === undefined)
  const hasReminders = items.data !== undefined || own !== undefined || recipe !== undefined
  const failed = [events, ...reminders].filter(({ error }) => error !== undefined)

  return (
    <Frame title="Oggi" primary={<PrimaryButton onClick={() => navigate('/agenda/nuovo')}>Aggiungi</PrimaryButton>}>
      <h2>{longDate(today)}</h2>
      {events.occurrences?.length === 0 && <p>Nessun impegno.</p>}
      {events.occurrences && events.occurrences.length > 0 && (
        <ul className="rows">
          {events.occurrences.map((event) => (
            <li key={event.eventId}>
              <EventRow event={event} />
            </li>
          ))}
        </ul>
      )}
      {!events.occurrences && (events.error === undefined ? <Wait /> : <p>Gli impegni di oggi non sono arrivati.</p>)}

      {(waiting || hasReminders) && (
        <section className="reminders">
          <h2>Da non dimenticare</h2>
          <ul className="rows">
            {items.data !== undefined && <Reminder href="/spesa" text={toBuyText(items.data)} action="Apri spesa" />}
            {own?.length === 0 && <Reminder href="/conti" text="Sei in pari" action="Apri conti" />}
            {own?.map((transfer) => (
              <Reminder key={transfer.from + transfer.to} href="/conti" text={debtText(transfer, me)} action="Apri conti" />
            ))}
            {recipe && <Reminder href={recipePath(recipe.id)} text={`Idea per oggi: ${recipe.title}`} action="Apri ricetta" />}
          </ul>
          {waiting && <Wait />}
        </section>
      )}

      {failed.length > 0 && (
        <div className="today-error">
          <p role="alert">{errorMessage(failed[0]!.error)}</p>
          <div className="actions">
            <SecondaryButton onClick={() => failed.forEach(({ reload }) => reload())}>Riprova</SecondaryButton>
          </div>
        </div>
      )}
    </Frame>
  )
}

/** How many things are to buy, in the shape of `useApi`. The list saved on the phone counts, also when it is not fresh. */
function useItemsToBuy() {
  const { items, loaded, problem, store } = useShoppingList(ITEMS_REFRESH_MS)
  const data = loaded ? items.filter(({ done }) => !done).length : undefined
  const error = loaded || !problem ? undefined : new ApiError(0, problem === 'offline' ? 'offline' : 'invalid_response')
  return { data, error, reload: () => void store.flush() }
}

function toBuyText(count: number) {
  if (count === 0) return 'Niente da comprare'
  return count === 1 ? '1 cosa da comprare' : `${count} cose da comprare`
}

function Reminder({ href, text, action }: { href: string; text: string; action: string }) {
  return (
    <li>
      <Link className="row reminder" href={href}>
        <span className="row-label">{text}</span>
        <small>{action}</small>
      </Link>
    </li>
  )
}

const Wait = () => <p role="status">Un momento…</p>
