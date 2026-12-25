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
 * switch at the right end. The switch turns with the press, and goes back when
 * the setting was not saved.
 */
export function PreferenceSwitch(props: PreferenceSwitchProps) {
  const [on, setOn] = createSignal(props.initial)
  const [failed, setFailed] = createSignal(false)
  let request: Readonly<{ action: string; body: FormData }>
  let busy = false
  const [, write] = createMutation(() =>
    http.post<Record<string, unknown>>(request.action, request.body, {
      headers: { Accept: 'application/json' },
    }),
  )
  const submit = async (event: SubmitEvent) => {
    if (!(event.target instanceof HTMLFormElement)) return
    event.preventDefault()
    if (busy) return
    busy = true
    // What is sent is read first: the field turns with the switch.
    request = {
      action: event.target.action,
      body: new FormData(event.target),
    }
    const before = on()
    setFailed(false)
    setOn(!before)
    try {
      const saved = (await write())[props.name]
      if (typeof saved !== 'boolean') throw new Error()
      setOn(saved)
    } catch {
      setOn(before)
      setFailed(true)
    } finally {
      busy = false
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
