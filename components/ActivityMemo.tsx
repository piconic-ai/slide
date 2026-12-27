'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { goOnFrom } from '../src/activity/activity-client'
import { activityText } from '../src/activity/activity-text'
import type { Lang } from '../src/site/i18n'
import { savingInTurn } from '../src/site/save-in-turn'
import { deleteStickyNote } from '../src/sticky-notes/delete-client'
import { saveMark } from '../src/sticky-notes/mark-client'
import { pendingDeletes, watchRemoval } from '../src/sticky-notes/undo-store'
import { MenuMark } from './MenuMark'
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { Toggle } from './ui/toggle'

/**
 * What a note says. A press draws the marker over it, and another one takes the
 * marker away (F54-AC10). It holds at once, and goes back when it was not saved. A
 * note on slides that nobody can open has its menu here, and not on them (F54-AC14).
 */
export function ActivityMemo(props: {
  id: string
  text: string
  marked: boolean
  closed: boolean
  lang: Lang
}) {
  const t = activityText[props.lang]
  const [marked, setMarked] = createSignal(props.marked)
  const [said, setSaid] = createSignal('')
  const [removed, setRemoved] = createSignal(false)
  const menu = 'note-menu-' + props.id
  let row: HTMLElement | undefined
  const saving = savingInTurn(
    props.marked,
    (to) => saveMark(props.id, to),
    (kept) => {
      setMarked(kept)
      setSaid(t.markFailed)
    },
  )
  const press = () => {
    setSaid('')
    setMarked(!marked())
    void saving.choose(marked())
  }
  const copy = async () => {
    setSaid('')
    try {
      await navigator.clipboard.writeText(props.text)
      setSaid(t.copied)
    } catch {
      setSaid(t.copyFailed)
    }
  }
  const remove = () => {
    const day = row?.closest('.day')
    pendingDeletes(deleteStickyNote).remove({
      id: props.id,
      page: null,
      // Told to whatever shows it, as below.
      restore: () => {},
    })
    // Its button, which had the focus, went with it.
    goOnFrom(day)
  }
  let unwatch: (() => void) | undefined
  onMount(() => {
    window.addEventListener('pagehide', saving.leave)
    if (props.closed)
      unwatch = watchRemoval(
        pendingDeletes(deleteStickyNote),
        props.id,
        setRemoved,
      )
  })
  onCleanup(() => {
    window.removeEventListener('pagehide', saving.leave)
    unwatch?.()
  })
  return (
    <li
      className="day-memo"
      hidden={removed()}
      ref={(element: HTMLElement) => {
        row = element
      }}
    >
      <Toggle type="button" pressed={marked()} title={t.mark} onClick={press}>
        <span className={props.text ? 'marker' : 'marker day-none'}>
          {props.text || t.noMemo}
        </span>
      </Toggle>
      {props.closed && (
        <DropdownMenuTrigger
          menu={menu}
          className="button-icon"
          aria-label={t.noteActions}
        >
          <span aria-hidden="true">⋯</span>
        </DropdownMenuTrigger>
      )}
      {props.closed && (
        <DropdownMenuContent id={menu}>
          {props.text && (
            <DropdownMenuItem onSelect={copy}>
              <MenuMark kind="copy" />
              {t.copy}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem variant="destructive" onSelect={remove}>
            <MenuMark kind="remove" />
            {t.remove}
          </DropdownMenuItem>
        </DropdownMenuContent>
      )}
      <p role="status">{said()}</p>
    </li>
  )
}
