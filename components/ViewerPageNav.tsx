'use client'

import {
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
} from '@barefootjs/client'
import { connectPageNav } from '../src/share/page-nav-client'
import {
  pageNavLabel,
  pageNavLabelChars,
  seekFraction,
  type PageNavState,
} from '../src/share/page-nav'

type SliderPointerEvent = PointerEvent & { currentTarget: HTMLDivElement }

export function ViewerPageNav(props: {
  previousLabel: string
  nextLabel: string
  seekLabel: string
}) {
  const [state, setState] = createSignal<PageNavState>({ kind: 'hidden' })
  const [compact, setCompact] = createSignal(false)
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
  let connection: ReturnType<typeof connectPageNav> | undefined
  const mount = (row: HTMLElement) => {
    const viewer = row.closest<HTMLElement>('.viewer')
    const frame = viewer?.querySelector<HTMLIFrameElement>(
      'iframe#deck[data-share]',
    )
    if (viewer && frame)
      connection = connectPageNav(viewer, frame, {
        state,
        setState,
        setPreview,
        setCompact,
      })
  }
  onCleanup(() => connection?.dispose())
  return (
    <div className="viewer-page-controls" ref={mount}>
      <button
        type="button"
        aria-label={props.previousLabel}
        onClick={() => connection?.turn('previous')}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="m15 5-7 7 7 7" />
        </svg>
      </button>
      <button
        type="button"
        aria-label={props.nextLabel}
        onClick={() => connection?.turn('next')}
      >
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
          onPointerDown={(event) =>
            connection?.down(event as SliderPointerEvent)
          }
          onPointerMove={(event) =>
            connection?.move(event as SliderPointerEvent)
          }
          onPointerUp={(event) => connection?.up(event as SliderPointerEvent)}
          onPointerCancel={() => connection?.cancel()}
          onKeyDown={(event) => connection?.key(event)}
        >
          <span className="viewer-seek-line">
            <span className="viewer-seek-fill" />
          </span>
        </div>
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
