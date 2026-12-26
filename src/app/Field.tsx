import { useId, type ComponentProps } from 'react'

/** Text field with its label above. Give it a `name` and read the form with FormData. */
export function Field({ label, ...props }: ComponentProps<'input'> & { label: string }) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="text" autoComplete="off" {...props} />
    </div>
  )
}
