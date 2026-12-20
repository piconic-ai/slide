'use client'

import { routeOf } from '@/zero/shared'
import { createMutation, createSignal, http } from '@barefootjs/client'

interface PreferenceProps {
  initial: boolean
  on: string
  off: string
  enable: string
  disable: string
  enableName: string
  disableName: string
  failed: string
}

export function TranslationPreference(props: PreferenceProps) {
  const [allowed, setAllowed] = createSignal(props.initial)
  const [busy, setBusy] = createSignal(false)
  const [failed, setFailed] = createSignal(false)
  let form: HTMLFormElement
  const [, write] = createMutation(() =>
    http.post<{ allowed: boolean }>(form.action, new FormData(form), {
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
      if (typeof result.allowed !== 'boolean') throw new Error()
      setAllowed(result.allowed)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div>
      <form
        method="post"
        action={routeOf('POST /settings/translation')}
        onSubmit={submit}
      >
        <span className="preference-state" aria-live="polite">
          {allowed() ? props.on : props.off}
        </span>
        <input type="hidden" name="allowed" value={allowed() ? '0' : '1'} />
        <button
          className="button-secondary"
          type="submit"
          disabled={busy()}
          aria-label={allowed() ? props.disableName : props.enableName}
        >
          {allowed() ? props.disable : props.enable}
        </button>
      </form>
      {failed() && <p role="alert">{props.failed}</p>}
    </div>
  )
}
