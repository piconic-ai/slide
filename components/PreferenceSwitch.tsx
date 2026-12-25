'use client'

import { Switch } from './ui/switch'
import { createSignal } from '@barefootjs/client'

interface PreferenceSwitchProps {
  id: string
  label: string
  /** Where the form goes. */
  action: string
  /** The field that says what the setting is to be, and the answer says is. */
  name: string
  /** Which of the settings behind the same address this one is. */
  kind?: string
  initial: boolean
  failed: string
}

/** What the setting now is, or null when it may not have been saved. */
async function save(action: string, body: FormData, name: string) {
  try {
    const response = await fetch(action, {
      method: 'POST',
      body,
      headers: { Accept: 'application/json' },
      // It arrives even when the page is left before the answer.
      keepalive: true,
    })
    const said = (await response.json()) as Record<string, unknown>
    const answer = response.ok ? said[name] : null
    return typeof answer === 'boolean' ? answer : null
  } catch {
    return null
  }
}

/**
 * A setting that is on or off and takes effect at once: its words, and the
 * switch at the right end. The switch turns with the press, and takes no other
 * one until the answer, so that two can never be saved in the wrong order.
 * When the setting was not saved, the switch goes back.
 */
export function PreferenceSwitch(props: PreferenceSwitchProps) {
  const [on, setOn] = createSignal(props.initial)
  const [saving, setSaving] = createSignal(false)
  const [failed, setFailed] = createSignal(false)
  const submit = async (event: SubmitEvent) => {
    const form = event.target
    if (!(form instanceof HTMLFormElement)) return
    event.preventDefault()
    if (saving()) return
    const before = on()
    // The form says what the press is to make of it, so it is read first.
    const saved = save(form.action, new FormData(form), props.name)
    setSaving(true)
    setFailed(false)
    setOn(!before)
    const answer = await saved
    setOn(answer ?? before)
    setFailed(answer === null)
    setSaving(false)
  }
  return (
    <div className="preference">
      <form method="post" action={props.action} onSubmit={submit}>
        <label for={props.id}>{props.label}</label>
        {props.kind !== undefined && (
          <input type="hidden" name="kind" value={props.kind} />
        )}
        <input type="hidden" name={props.name} value={on() ? '0' : '1'} />
        <Switch
          id={props.id}
          type="submit"
          checked={on()}
          aria-busy={saving() ? 'true' : undefined}
        />
      </form>
      {failed() && <p role="alert">{props.failed}</p>}
    </div>
  )
}
