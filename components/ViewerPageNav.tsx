'use client'

import {
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
} from '@barefootjs/client'
import { createPageNavHandle } from '../src/share/page-nav-client'
import {
  pageNavWords,
  seekFraction,
  type PageNavState,
} from '../src/share/page-nav'
import { NEXT_MARK, PREVIOUS_MARK } from '../src/share/slide-marks'

/**
 * The row of the pages under the slides. It shows no number: whether the slides have
 * numbers is up to their author (F03-AC284). Who hears the page is told which one it is.
 */
export function ViewerPageNav(props: {
  previousLabel: string
  nextLabel: string
  seekLabel: string
  page: string
  pageOf: string
}) {
  const [state, setState] = createSignal<PageNavState>({ kind: 'hidden' })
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
  // By name: the compiler hands the browser only the props that it sees used.
  const words = createMemo(() =>
    pageNavWords(state(), { page: props.page, pageOf: props.pageOf }),
  )
  // The page's CSP refuses a style attribute, so the position goes through
  // the CSSOM as a custom property.
  let slider: HTMLElement | undefined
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
    if (viewer && frame)
      nav.connect(viewer, frame, { state, setState, setPreview })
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
          <path d={PREVIOUS_MARK} />
        </svg>
      </button>
      <button type="button" aria-label={props.nextLabel} onClick={nav.next}>
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d={NEXT_MARK} />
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
          aria-valuetext={words()}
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
      </div>
      <span className="visually-hidden">{seekable() ? '' : words()}</span>
    </div>
  )
}
