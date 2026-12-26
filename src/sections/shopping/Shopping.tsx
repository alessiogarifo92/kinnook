import { useEffect, useRef, useState } from 'react'
import { Frame, PrimaryButton } from '../../app/Frame.tsx'
import { TrashIcon } from '../../app/icons.tsx'
import { NotFound } from '../../app/NotFound.tsx'
import { navigate } from '../../app/router.tsx'
import { AddItem } from './AddItem.tsx'
import { groupByAisle, type Item } from './list.ts'
import { problemMessage } from './problem.ts'
import { useShoppingList } from './ShoppingProvider.tsx'
import './shopping.css'

/** How long rows stay still after the last check-off, so that the next one does not move under the finger. */
const SETTLE_MS = 2000

export function Shopping({ segments }: { segments: string[] }) {
  if (segments.length === 0) return <List />
  if (segments.length === 1 && segments[0] === 'nuovo') return <AddItem />
  return <NotFound />
}

function List() {
  const { items, loaded, problem, refused, store } = useShoppingList()
  const { justChecked, hold } = useJustChecked()
  /** The last item deleted here, until something else is done. */
  const [removed, setRemoved] = useState<Item | null>(null)

  function toggle(item: Item) {
    setRemoved(null)
    if (!item.done) hold(item.id)
    store.check(item.id, !item.done)
  }

  function remove(item: Item) {
    setRemoved(item)
    store.remove(item.id)
  }

  /** A deleted item stays deleted on every phone: what comes back is a new one. */
  function putBack({ name, qty, aisle, done }: Item) {
    setRemoved(null)
    const id = store.add({ name, qty, aisle })
    if (done) store.check(id, true)
  }

  const rows = (some: Item[]) => (
    <ul className="rows">
      {some.map((item) => (
        <li key={item.id} className="item">
          <label className="check">
            <input type="checkbox" checked={item.done} onChange={() => toggle(item)} />
            <span className="item-text">
              <span className="item-name">{item.name}</span>
              {item.qty && <small>{item.qty}</small>}
            </span>
          </label>
          <button type="button" className="item-remove" aria-label={`Togli ${item.name}`} onClick={() => remove(item)}>
            <TrashIcon />
          </button>
        </li>
      ))}
    </ul>
  )

  function content() {
    const waiting = problem ? (
      <>
        <h2>La lista non è ancora arrivata</h2>
        <p>Comparirà qui da sola. Intanto puoi già aggiungere prodotti.</p>
      </>
    ) : (
      <p role="status">Un momento…</p>
    )
    if (loaded && items.length === 0) {
      return (
        <>
          <h2>La lista è vuota</h2>
          <p>Aggiungi quello che manca: lo vedrà tutta la famiglia.</p>
        </>
      )
    }
    const left = items.filter((item) => !item.done).length
    const taken = items.filter((item) => item.done && !justChecked.has(item.id))
    const groups = groupByAisle(items.filter((item) => !item.done || justChecked.has(item.id)))
    return (
      <>
        {loaded ? <h2>{left > 0 ? `${left} da comprare` : 'Tutto preso'}</h2> : waiting}
        {groups.map(({ label, items }) => (
          <section key={label}>
            {label && <h3>{label}</h3>}
            {rows(items)}
          </section>
        ))}
        {taken.length > 0 && (
          <section>
            <h3>Già presi</h3>
            {rows(taken)}
          </section>
        )}
      </>
    )
  }

  return (
    <Frame
      title="Spesa"
      error={problemMessage(problem, refused)}
      primary={
        <>
          {removed && (
            <div className="list-note">
              <p role="status">{removed.name} tolto dalla lista.</p>
              <button type="button" onClick={() => putBack(removed)}>
                Annulla
              </button>
            </div>
          )}
          <PrimaryButton onClick={() => navigate('/spesa/nuovo')}>Aggiungi prodotto</PrimaryButton>
        </>
      }
    >
      {content()}
    </Frame>
  )
}

/** The items checked off here a moment ago, which stay in their place until `SETTLE_MS` after the last one. */
function useJustChecked() {
  const [justChecked, setJustChecked] = useState<ReadonlySet<string>>(new Set())
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  function hold(id: string) {
    setJustChecked((ids) => new Set(ids).add(id))
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setJustChecked(new Set()), SETTLE_MS)
  }

  return { justChecked, hold }
}
