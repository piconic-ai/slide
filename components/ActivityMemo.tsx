'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { saveMark } from '../src/activity/activity-client'
import { activityText } from '../src/activity/activity-text'
import type { Lang } from '../src/site/i18n'
import { savingInTurn } from '../src/site/save-in-turn'
import { Toggle } from './ui/toggle'

/**
 * What a note says. A press draws the marker over it, and another one takes the
 * marker away (F54-AC10). It holds at once, and goes back when it was not saved.
 */
export function ActivityMemo(props: {
  id: string
  text: string
  marked: boolean
  lang: Lang
}) {
  const t = activityText[props.lang]
  const [marked, setMarked] = createSignal(props.marked)
  const [failed, setFailed] = createSignal(false)
  const saving = savingInTurn(
    props.marked,
    (to) => saveMark(props.id, to),
    (kept) => {
      setMarked(kept)
      setFailed(true)
    },
  )
  const press = () => {
    setFailed(false)
    setMarked(!marked())
    void saving.choose(marked())
  }
  onMount(() => window.addEventListener('pagehide', saving.leave))
  onCleanup(() => window.removeEventListener('pagehide', saving.leave))
  return (
    <li className="day-memo">
      <Toggle type="button" pressed={marked()} title={t.mark} onClick={press}>
        <span className={props.text ? 'marker' : 'marker day-none'}>
          {props.text || t.noMemo}
        </span>
      </Toggle>
      <p role="status">{failed() ? t.markFailed : ''}</p>
    </li>
  )
}
