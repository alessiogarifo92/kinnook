import { describe, expect, it } from 'vitest'
import { formatCents, isEqualSplit, parseCents, splitEqually, toField } from './money.ts'

const NBSP = '\u00a0'

describe('reading an amount typed in Italian', () => {
  it.each([
    ['12,50', 1250],
    ['12,5', 1250],
    ['12', 1200],
    ['12,', 1200],
    [',50', 50],
    ['0,07', 7],
    ['0', 0],
    [' € 12,50 ', 1250],
    ['12,50€', 1250],
    ['1.234,50', 123450],
    ['1.234', 123400],
    ['1.234.567,89', 123456789],
    ['1.500', 150000],
    ['10.000', 1000000],
    ['0,5', 50],
    // Some keyboards only have the dot.
    ['12.50', 1250],
    ['12.5', 1250],
    ['0.50', 50],
    ['.50', 50],
    // Not 1998 or 114: no arithmetic with fractions.
    ['19,99', 1999],
    ['1,15', 115],
  ])('%j is %i cents', (text, cents) => {
    expect(parseCents(text)).toBe(cents)
  })

  it.each(['', ' ', ',', '€', 'dieci', '-5', '12,345', '1,2,3', '1.23,50', '12.34.567', '1234.567,00', '1e3', '12 50',
    // The dot cannot be the one of the thousands: it was meant as a comma, but not as cents.
    '0.500', '0.500,00', '00.500', '012.500', '0.001', '.500', '1.2345', '12.', '1,500', '1,234.50'])(
    '%j is not an amount',
    (text) => {
      expect(parseCents(text)).toBeNull()
    },
  )
})

it.each([
  [6230, `€${NBSP}62,30`],
  [5, `€${NBSP}0,05`],
  [123450, `€${NBSP}1.234,50`],
  [100000000, `€${NBSP}1.000.000,00`],
])('writes %i cents as %s', (cents, text) => {
  expect(formatCents(cents)).toBe(text)
  expect(parseCents(toField(cents))).toBe(cents)
})

describe('equal split', () => {
  it('gives the cents that are left over to the first ones, always in the same way', () => {
    expect(splitEqually(1000, ['a', 'b', 'c'])).toEqual([
      { memberId: 'a', cents: 334 },
      { memberId: 'b', cents: 333 },
      { memberId: 'c', cents: 333 },
    ])
    expect(splitEqually(1001, ['a', 'b', 'c']).map(({ cents }) => cents)).toEqual([334, 334, 333])
    expect(splitEqually(1, ['a', 'b']).map(({ cents }) => cents)).toEqual([1, 0])
    expect(splitEqually(500, ['a'])).toEqual([{ memberId: 'a', cents: 500 }])
    expect(splitEqually(500, [])).toEqual([])
  })

  it('always adds up to the total, with shares at most one cent apart', () => {
    for (let people = 1; people <= 9; people++) {
      const ids = Array.from({ length: people }, (_, i) => `m${i}`)
      for (const total of [1, 2, 7, 99, 100, 101, 1999, 6230, 99_999_999, 100_000_000]) {
        const shares = splitEqually(total, ids).map(({ cents }) => cents)
        expect(shares.reduce((a, b) => a + b, 0)).toBe(total)
        expect(Math.max(...shares) - Math.min(...shares)).toBeLessThanOrEqual(1)
        expect(shares.every(Number.isInteger)).toBe(true)
      }
    }
  })

  it('is recognised in a saved expense', () => {
    const order = ['a', 'b', 'c']
    expect(isEqualSplit(1000, splitEqually(1000, order).toReversed(), order)).toBe(true)
    expect(isEqualSplit(1000, splitEqually(1000, ['a', 'c']), order)).toBe(true)
    expect(isEqualSplit(1000, [{ memberId: 'a', cents: 333 }, { memberId: 'b', cents: 333 }, { memberId: 'c', cents: 334 }], order)).toBe(false)
    expect(isEqualSplit(1000, [{ memberId: 'a', cents: 1000 }, { memberId: 'b', cents: 0 }], order)).toBe(false)
  })
})
