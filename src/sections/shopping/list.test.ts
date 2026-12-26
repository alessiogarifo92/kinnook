import { describe, expect, it } from 'vitest'
import { apply, groupByAisle, timeOf, type Change, type Item } from './list.ts'

const T = (minute: number) => new Date(Date.UTC(2026, 0, 1, 10, minute)).toISOString()
const milk: Item = { id: 'i1', name: 'Latte', qty: '2 litri', aisle: 'dairy_eggs', done: false, updatedAt: T(5) }
const bread: Item = { id: 'i2', name: 'Pane', qty: null, aisle: null, done: false, updatedAt: T(5) }

describe('apply', () => {
  const add: Change = { type: 'add', id: 'i2', name: 'Pane', qty: null, aisle: null, at: T(5) }

  it('adds at the end, once', () => {
    const items = apply([milk], add)
    expect(items).toEqual([milk, bread])
    expect(apply(items, add)).toEqual(items)
  })

  it('checks off and undoes with absolute values', () => {
    const check = (done: boolean, minute: number): Change => ({ type: 'check', id: 'i1', done, at: T(minute) })
    const done = apply([milk, bread], check(true, 6))
    expect(done).toEqual([{ ...milk, done: true, updatedAt: T(6) }, bread])
    expect(apply(done, check(true, 6))).toEqual(done)
    expect(apply(done, check(false, 7))[0]!.done).toBe(false)
  })

  it('ignores a check-off older than what the item already says', () => {
    expect(apply([milk], { type: 'check', id: 'i1', done: true, at: T(4) })).toEqual([milk])
  })

  it('deletes, and ignores changes to what is gone', () => {
    expect(apply([milk, bread], { type: 'delete', id: 'i1', at: T(1) })).toEqual([bread])
    expect(apply([bread], { type: 'check', id: 'i1', done: true, at: T(9) })).toEqual([bread])
    expect(apply([bread], { type: 'delete', id: 'i1', at: T(9) })).toEqual([bread])
  })
})

it('dates a change after what the user was looking at, also when the clock of the phone is behind', () => {
  expect(timeOf(milk, Date.parse(T(8)))).toBe(T(8))
  expect(timeOf(milk, Date.parse(T(1)))).toBe('2026-01-01T10:05:00.001Z')
  expect(timeOf(undefined, Date.parse(T(1)))).toBe(T(1))
})

describe('groupByAisle', () => {
  const inAisle = (id: string, aisle: Item['aisle']): Item => ({ ...bread, id, aisle })

  it('follows the order of the shop, with the others last', () => {
    const groups = groupByAisle([inAisle('a', null), inAisle('b', 'frozen'), inAisle('c', 'produce'), inAisle('d', 'frozen')])
    expect(groups.map(({ label, items }) => [label, items.map(({ id }) => id).join()])).toEqual([
      ['Frutta e verdura', 'c'],
      ['Surgelati', 'b,d'],
      ['Altro', 'a'],
    ])
  })

  it('puts an aisle that this version does not know with the others', () => {
    const groups = groupByAisle([inAisle('a', 'garden' as Item['aisle']), inAisle('b', 'frozen'), inAisle('c', null)])
    expect(groups.map(({ label, items }) => [label, items.map(({ id }) => id).join()])).toEqual([
      ['Surgelati', 'b'],
      ['Altro', 'a,c'],
    ])
  })

  it('has no title when no item has an aisle', () => {
    expect(groupByAisle([bread])).toEqual([{ label: null, items: [bread] }])
    expect(groupByAisle([])).toEqual([])
  })
})
