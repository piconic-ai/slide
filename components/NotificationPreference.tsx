'use client'

import { Button } from './ui/button'
import { routeOf } from '@/zero/shared'
import { createMutation, createSignal, http } from '@barefootjs/client'

interface PreferenceProps {
  kind: string
  initial: boolean
  label: string
  on: string
  off: string
  enable: string
  disable: string
  enableName: string
  disableName: string
  failed: string
}

export function NotificationPreference(props: PreferenceProps) {
  const [receive, setReceive] = createSignal(props.initial)
  const [busy, setBusy] = createSignal(false)
  const [failed, setFailed] = createSignal(false)
  let form: HTMLFormElement
  const [, write] = createMutation(() =>
    http.post<{ receive: boolean }>(form.action, new FormData(form), {
      headers: { Accept: 'application/json' },
    }),
  )
  const submit = async (event: SubmitEvent) => {
    if (!(event.target instanceof HTMLFormElement)) return
    event.preventDefault()
    if (busy()) return
    form = event.target
    setBusy(true)
    setFailed(false)
    try {
      const result = await write()
      if (typeof result.receive !== 'boolean') throw new Error()
      setReceive(result.receive)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <li>
      <form
        method="post"
        action={routeOf('POST /notifications/preferences')}
        onSubmit={submit}
      >
        <span className="preference-kind">{props.label}</span>
        <span className="preference-state" aria-live="polite">
          {receive() ? props.on : props.off}
        </span>
        <input type="hidden" name="kind" value={props.kind} />
        <input type="hidden" name="receive" value={receive() ? '0' : '1'} />
        <Button
          variant="outline"
          type="submit"
          disabled={busy()}
          aria-label={receive() ? props.disableName : props.enableName}
        >
          {receive() ? props.disable : props.enable}
        </Button>
      </form>
      {failed() && <p role="alert">{props.failed}</p>}
    </li>
  )
}
