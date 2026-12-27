'use client'

import type { Lang } from '../src/site/i18n'
import { stickyText } from '../src/sticky-notes/viewer-text'

/**
 * A note as it stands beside the slides (F48-AC114): a white sheet, or a faint one
 * where another page is in view, to which a press on it leads.
 */
export function ViewerNote(props: {
  lang: Lang
  text: string
  marked: boolean
  isHere: boolean
  /** The page it is on, and where that is; null for a note that is on none. */
  page: number | null
  href: string | null
  onGo: (page: number) => void
}) {
  const t = stickyText[props.lang]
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
      <a
        href={props.href ?? undefined}
        hidden={props.isHere || props.href === null}
        aria-label={props.page === null ? undefined : t.tab(props.page)}
        onClick={go}
      />
    </li>
  )
}
