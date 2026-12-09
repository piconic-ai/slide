'use client'

import {
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
} from '@barefootjs/client'
import { createPageNavHandle } from '../src/share/page-nav-client'
import {
  pageNavLabel,
  pageNavLabelChars,
  seekFraction,
  type PageNavState,
} from '../src/share/page-nav'

import { seekTabs } from '../src/share/seek-tabs'
import { stickyText } from '../src/sticky-notes/viewer-text'
import type { Lang } from '../src/site/i18n'

export function ViewerPageNav(props: {
  lang: Lang
  previousLabel: string
  nextLabel: string
  seekLabel: string
}) {
  const [state, setState] = createSignal<PageNavState>({ kind: 'hidden' })
  const [compact, setCompact] = createSignal(false)
  const [notePages, setNotePages] = createSignal<number[]>([])
  const [trackWidth, setTrackWidth] = createSignal(0)
  const tabs = createMemo(() => {
    const current = state()
    return current.kind === 'seek'
      ? seekTabs({ ...current, pages: notePages(), width: trackWidth() })
      : []
  })
  const [preview, setPreview] = createSignal<number | null>(null)
  // Separate memos: the slider is kept (and its focus with it) while only
  // the page changes.
  const seekable = createMemo(() => state().kind === 'seek')
  const seekTotal = createMemo(() => {
    const current = state()
    return current.kind === 'seek' ? current.total : 0
  })
  const seekPage = createMemo(() => {
    const current = state()
    return current.kind === 'seek' ? current.page : 0
  })
  const progress = createMemo(() => preview() ?? seekFraction(state()))
  // The page's CSP refuses a style attribute, so the position goes through
  // the CSSOM as a custom property.
  let slider: HTMLElement | undefined
  let label: HTMLElement | undefined
  createEffect(() => {
    const chars = String(pageNavLabelChars(state(), compact()))
    label?.style.setProperty('--label-chars', chars)
  })
  createEffect(() => {
    const position = String(progress())
    slider?.style.setProperty('--seek', position)
  })
  const nav = createPageNavHandle()
  const mount = (row: HTMLElement) => {
    const viewer = row.closest<HTMLElement>('.viewer')
    const frame = viewer?.querySelector<HTMLIFrameElement>(
      'iframe#deck[data-share]',
    )
    const track = row.querySelector('.viewer-seek')
    if (viewer && frame && track)
      nav.connect(
        viewer,
        frame,
        {
          state,
          setState,
          setPreview,
          setCompact,
          setNotePages,
          setTrackWidth,
        },
        track,
      )
  }
  onCleanup(nav.dispose)
  return (
    <div className="viewer-page-controls" ref={mount}>
      <button
        type="button"
        aria-label={props.previousLabel}
        onClick={nav.previous}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="m15 5-7 7 7 7" />
        </svg>
      </button>
      <button type="button" aria-label={props.nextLabel} onClick={nav.next}>
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="m9 5 7 7-7 7" />
        </svg>
      </button>
      <div className="viewer-seek-space">
        <div
          className="viewer-seek"
          role="slider"
          tabindex={0}
          hidden={!seekable()}
          ref={(element: HTMLElement) => {
            slider = element
          }}
          aria-label={props.seekLabel}
          aria-valuemin={1}
          aria-valuemax={seekTotal()}
          aria-valuenow={seekPage()}
          onPointerDown={nav.down}
          onPointerMove={nav.move}
          onPointerUp={nav.up}
          onPointerCancel={nav.cancel}
          onKeyDown={nav.key}
        >
          <span className="viewer-seek-line">
            <span className="viewer-seek-fill" />
          </span>
        </div>
        {tabs().map((tab) => (
          <button
            key={tab.pages.join(',') + ':' + tab.percent}
            className="viewer-seek-tab"
            type="button"
            aria-label={stickyText[props.lang].tabs(tab.pages)}
            aria-current={tab.current ? 'true' : undefined}
            data-page={tab.pages[0]}
            data-current={tab.current ? '' : undefined}
            data-merged={tab.pages.length > 1 ? '' : undefined}
            ref={(element: HTMLElement) =>
              element.style.setProperty('--x', tab.percent + '%')
            }
            onClick={nav.openNote}
          />
        ))}
      </div>
      <span
        className="viewer-page-label"
        ref={(element: HTMLElement) => {
          label = element
        }}
      >
        {pageNavLabel(state(), compact())}
      </span>
    </div>
  )
}
