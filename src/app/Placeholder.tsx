import { Frame, PrimaryButton } from './Frame.tsx'

/** Stands in for a section that is not built yet; its primary button is shown but disabled. */
export function Placeholder({ title, action, text }: { title: string; action: string; text: string }) {
  return (
    <Frame title={title} primary={<PrimaryButton disabled>{action}</PrimaryButton>}>
      <h2>Sezione in arrivo</h2>
      <p>{text}</p>
    </Frame>
  )
}
