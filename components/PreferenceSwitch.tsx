'use client'

import { Switch } from './ui/switch'
import { createMutation, createSignal, http } from '@barefootjs/client'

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

/**
 * A setting that is on or off and takes effect at once: its words, and the
 * switch at the right end. The switch turns with the press. What is pressed
 * while an answer is awaited is sent after it, and when a setting was not
 * saved, the switch goes back to what was.
 */
export function PreferenceSwitch(props: PreferenceSwitchProps) {
  const [on, setOn] = createSignal(props.initial)
  const [failed, setFailed] = createSignal(false)
  let request: Readonly<{ action: string; body: FormData }>
  let saved = props.initial
  let saving = false
  const [, write] = createMutation(() =>
    http.post<Record<string, unknown>>(request.action, request.body, {
      headers: { Accept: 'application/json' },
    }),
  )
  const save = async (form: HTMLFormElement) => {
    const next = on()
    const body = new FormData(form)
    body.set(props.name, next ? '1' : '0')
    request = { action: form.action, body }
    const answer = (await write())[props.name]
    if (typeof answer !== 'boolean') throw new Error()
    saved = answer
    if (answer !== next) setOn(answer)
  }
  const submit = async (event: SubmitEvent) => {
    const form = event.target
    if (!(form instanceof HTMLFormElement)) return
    event.preventDefault()
    setFailed(false)
    setOn(!on())
    if (saving) return
    saving = true
    try {
      do await save(form)
      while (on() !== saved)
    } catch {
      setOn(saved)
      setFailed(true)
    } finally {
      saving = false
    }
  }
  return (
    <div className="preference">
      <form method="post" action={props.action} onSubmit={submit}>
        <label for={props.id}>{props.label}</label>
        {props.kind !== undefined && (
          <input type="hidden" name="kind" value={props.kind} />
        )}
        <input type="hidden" name={props.name} value={on() ? '0' : '1'} />
        <Switch id={props.id} type="submit" checked={on()} />
      </form>
      {failed() && <p role="alert">{props.failed}</p>}
    </div>
  )
}
