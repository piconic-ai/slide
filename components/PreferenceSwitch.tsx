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

/**
 * A setting that is on or off and takes effect at once: its words, and the
 * switch at the right end. The switch turns with the press. What is pressed
 * while an answer is awaited is sent after it, or at once when the page is
 * left. When a setting was not saved, the switch goes back to what was.
 */
export function PreferenceSwitch(props: PreferenceSwitchProps) {
  const [on, setOn] = createSignal(props.initial)
  const [failed, setFailed] = createSignal(false)
  let saved = props.initial
  let saving = false
  /** The switch was pressed, and what it shows is not sent yet. */
  let unsent = false
  const save = async (form: HTMLFormElement) => {
    unsent = false
    const body = new FormData(form)
    body.set(props.name, on() ? '1' : '0')
    let answer: unknown
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        body,
        headers: { Accept: 'application/json' },
        // It arrives even when the page is left before the answer.
        keepalive: true,
      })
      if (response.ok)
        answer = ((await response.json()) as Record<string, unknown>)[
          props.name
        ]
    } catch {
      // No answer: the setting is taken to be what it was.
    }
    if (typeof answer === 'boolean') saved = answer
    if (unsent) return
    setOn(saved)
    setFailed(typeof answer !== 'boolean')
  }
  const submit = async (event: SubmitEvent) => {
    const form = event.target
    if (!(form instanceof HTMLFormElement)) return
    event.preventDefault()
    setFailed(false)
    setOn(!on())
    unsent = true
    if (saving) return
    saving = true
    const leave = () => {
      if (unsent) void save(form)
    }
    window.addEventListener('pagehide', leave)
    while (unsent) await save(form)
    window.removeEventListener('pagehide', leave)
    saving = false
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
