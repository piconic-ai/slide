'use client'

import { createSignal } from '@barefootjs/client'
import {
  loadDays,
  rememberDays,
  type MoreDays,
} from '../src/activity/activity-client'
import { activityText } from '../src/activity/activity-text'
import type { ActivityQuery } from '../src/activity/query'
import type { Lang } from '../src/site/i18n'
import type { Child } from '../types'
import { ActivityDay } from './ActivityDay'
import { Button } from './ui/button'

/** The days that a query asks for, and the way to the ones before (F54-AC13). */
export function ActivityDays(props: {
  lang: Lang
  query: ActivityQuery
  first: MoreDays
  /** Whether the notes are read here, and not only counted. */
  memos: boolean
  /** What is said once the last of them was taken away. */
  children?: Child
}) {
  const t = activityText[props.lang]
  const [shown, setShown] = createSignal<MoreDays>(props.first)
  const [state, setState] = createSignal<'ready' | 'busy' | 'failed'>('ready')
  let list: HTMLElement | undefined
  const press = async (event: MouseEvent) => {
    const button = event.currentTarget as HTMLElement
    const before = shown()
    if (before.next === null || state() === 'busy') return
    setState('busy')
    try {
      const came = await loadDays(props.query, before.next)
      const days = [...before.days, ...came.days]
      const held = document.activeElement === button
      setShown({ days, next: came.next })
      // One goes on from the first day that came, and not past all of them.
      if (held)
        queueMicrotask(() =>
          list?.children[before.days.length]?.querySelector('h2')?.focus(),
        )
      setState('ready')
      rememberDays({ ...props.query, days: days.length }, list)
    } catch {
      setState('failed')
    }
  }
  return (
    <div className="days">
      <div
        ref={(element: HTMLElement) => {
          list = element
        }}
      >
        {shown().days.map((day, n) => (
          <ActivityDay
            key={day.key}
            day={day}
            lang={props.lang}
            newest={n === 0}
            memos={props.memos}
          />
        ))}
      </div>
      <div className="days-none" hidden={shown().next !== null}>
        {props.children}
      </div>
      <div className="days-more" hidden={shown().next === null}>
        <p role="status">{state() === 'failed' ? t.moreFailed : ''}</p>
        <Button
          type="button"
          variant="outline"
          aria-busy={state() === 'busy' ? 'true' : undefined}
          onClick={press}
        >
          {state() === 'failed' ? t.retry : t.more}
        </Button>
      </div>
    </div>
  )
}
