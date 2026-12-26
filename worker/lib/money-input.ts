import { isDate } from './dates.ts'
import { apiError } from './errors.ts'

// Anything outside is a year typed halfway.
const FIRST_DATE = '2000-01-01'
const LAST_DATE = '2199-12-31'

/** The form of every id, those made by the phones included. */
export const isId = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,64}$/.test(value)

/** A whole number of cents, zero included. */
export const isCents = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0

/** The day of an expense or of a settlement. */
export function readExpenseDate(value: unknown) {
  if (typeof value !== 'string' || !isDate(value) || value < FIRST_DATE || value > LAST_DATE) throw apiError(400, 'invalid_date')
  return value
}
