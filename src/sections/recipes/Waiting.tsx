import { Frame, PrimaryButton } from '../../app/Frame.tsx'
import { navigate } from '../../app/router.tsx'
import { ApiError } from '../../lib/api.ts'
import { errorMessage } from '../../lib/messages.ts'

type WaitingProps = { title: string; back?: string; error: unknown; reload: () => void }

/** A page whose data is on its way, or did not arrive. */
export function Waiting({ title, back, error, reload }: WaitingProps) {
  if (error === undefined) {
    return (
      <Frame title={title} {...(back && { back })}>
        <p role="status">Un momento…</p>
      </Frame>
    )
  }
  const gone = error instanceof ApiError && error.code === 'recipe_not_found'
  return (
    <Frame
      title={title}
      {...(back && { back })}
      primary={
        gone ? (
          <PrimaryButton onClick={() => navigate('/ricette', { replace: true })}>Vai alle ricette</PrimaryButton>
        ) : (
          <PrimaryButton onClick={reload}>Riprova</PrimaryButton>
        )
      }
    >
      <p role="alert">{errorMessage(error)}</p>
    </Frame>
  )
}
