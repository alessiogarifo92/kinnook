import { describe, expect, it } from 'vitest'
import { suggestTransfers, type Balance } from './settle-up.ts'

const balances = (...cents: number[]): Balance[] => cents.map((value, i) => ({ memberId: 'abcdefghi'[i]!, cents: value }))
const suggested = (...cents: number[]) => suggestTransfers(balances(...cents)).map(({ from, to, cents }) => `${from}>${to} ${cents}`)
const pay = (all: Balance[], { from, to, cents }: { from: string; to: string; cents: number }) =>
  all.map((one) => ({
    ...one,
    cents: one.cents + (one.memberId === from ? cents : 0) - (one.memberId === to ? cents : 0),
  }))

describe('suggested settle-up', () => {
  it('asks nothing when nobody owes anything', () => {
    expect(suggested()).toEqual([])
    expect(suggested(0, 0, 0)).toEqual([])
  })

  it('goes from who owes to who is owed', () => {
    expect(suggested(-2450, 2450)).toEqual(['a>b 2450'])
    expect(suggested(3000, -1000, -2000)).toEqual(['b>a 1000', 'c>a 2000'])
    expect(suggested(-3000, 1000, 2000)).toEqual(['a>b 1000', 'a>c 2000'])
    expect(suggested(-1000, -1000, 1500, 500)).toEqual(['a>c 1000', 'b>c 500', 'b>d 500'])
  })

  // The API refuses a payment that is no longer suggested, which is what keeps two phones from recording it twice.
  it('ends at zero in any order, and what is paid leaves the other suggestions as they are', () => {
    // A small generator with a fixed seed: the same cases on every run.
    let seed = 7
    const random = (max: number) => (seed = (seed * 48271) % 2147483647) % max
    for (let round = 0; round < 300; round++) {
      const cents = Array.from({ length: 1 + random(7) }, () => random(4001) - 2000)
      let left = balances(...cents, -cents.reduce((a, b) => a + b, 0))
      const transfers = suggestTransfers(left)
      expect(transfers.length).toBeLessThan(left.length)
      while (transfers.length > 0) {
        const [paid] = transfers.splice(random(transfers.length), 1)
        expect(paid!.cents).toBeGreaterThan(0)
        left = pay(left, paid!)
        expect(suggestTransfers(left)).toEqual(transfers)
      }
      expect(left.every((one) => one.cents === 0)).toBe(true)
    }
  })
})
