'use client'

import type { Lang } from '../src/site/i18n'
import type { NoteAct } from '../src/sticky-notes/note-actions-client'
import { stickyText } from '../src/sticky-notes/viewer-text'
import { MenuMark } from './MenuMark'
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'

/**
 * A note as it stands beside the slides or under their title (F48-AC160): a sheet with
 * its menu (F48-AC116), or a faint one where another page is in view, to which a press
 * on it leads.
 */
export function ViewerNote(props: {
  lang: Lang
  id: string
  text: string
  marked: boolean
  isHere: boolean
  /** Whether it was stuck just now, also where the page was turned since (F48-AC155). */
  isNew: boolean
  /** The page it is on, and where that is; null for a note that is on none. */
  page: number | null
  href: string | null
  onGo: (page: number) => void
  onAct: (what: NoteAct) => void
}) {
  const t = stickyText[props.lang]
  const menu = 'note-menu-' + props.id
  const go = (event: MouseEvent) => {
    const elsewhere =
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
    if (elsewhere || props.page === null) return
    event.preventDefault()
    props.onGo(props.page)
  }
  return (
    <li
      className="paper"
      data-new={props.isNew ? '' : undefined}
      data-here={
        props.isHere ? (props.page === null ? 'always' : 'page') : undefined
      }
    >
      <p>
        <span className="visually-hidden">{props.marked ? t.marked : ''}</span>
        <span className="marker" data-marked={props.marked ? '' : undefined}>
          {props.text || t.noMemo}
        </span>
      </p>
      <DropdownMenuTrigger
        menu={menu}
        className="button-icon"
        aria-label={t.actions}
        hidden={!props.isHere}
      >
        <span aria-hidden="true">⋯</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent id={menu}>
        <DropdownMenuItem onSelect={() => props.onAct('edit')}>
          <MenuMark kind="edit" />
          {t.edit}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => props.onAct('mark')}>
          <MenuMark kind="marker" />
          {props.marked ? t.unmark : t.mark}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => props.onAct('copy')}>
          <MenuMark kind="copy" />
          {t.copyNote}
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => props.onAct('remove')}
        >
          <MenuMark kind="remove" />
          {t.remove}
        </DropdownMenuItem>
      </DropdownMenuContent>
      <a
        href={props.href ?? undefined}
        hidden={props.isHere || props.href === null}
        aria-label={props.page === null ? undefined : t.toNote(props.page)}
        onClick={go}
      />
    </li>
  )
}
