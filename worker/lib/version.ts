import { apiError } from './errors.ts'
import { isId } from './money-input.ts'

/**
 * What a form knows of the row it changes. The change is saved only if the row still has that `version`, or if its last
 * change came from the same form: another try after the answer was lost, maybe with a correction.
 */
export type Basis = {
  /** Null for a row that the form adds. */
  version: number | null
  /** Made by the phone, one for each time a form is opened. */
  saveId: string
}

/** The part of a `PUT` that says what is being changed. */
export function readBasis({ version, saveId }: Record<string, unknown>) {
  if (!Number.isSafeInteger(version) || (version as number) < 1 || !isId(saveId)) throw apiError(400, 'invalid_version')
  return { version: version as number, saveId }
}
