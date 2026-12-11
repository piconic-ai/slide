'use client'

import { createSignal, onMount, onCleanup } from '@barefootjs/client'
import { createReadingHistory } from '../src/share/reading-history'
import { createReadingHistoryPort } from '../src/share/reading-screen-client'
import {
  nextReadingScreen,
  type ReadingScreen,
} from '../src/share/reading-screen'

export function ViewerReading(props: {
  label: string
  backLabel: string
  title: string
}) {
  const [screen, setScreen] = createSignal<ReadingScreen>({ kind: 'viewer' })
  let trigger: HTMLButtonElement
  let backButton: HTMLButtonElement
  let history: ReturnType<typeof createReadingHistory>
  onMount(() => {
    history = createReadingHistory(
      createReadingHistoryPort(window),
      screen,
      (action) => {
        const next = nextReadingScreen(screen(), action)
        setScreen(next)
        const open = next.kind === 'vertical'
        document.documentElement.classList.toggle('reading-open', open)
        queueMicrotask(() => (open ? backButton : trigger).focus())
      },
    )
  })
  onCleanup(() => {
    history?.dispose()
    document.documentElement.classList.remove('reading-open')
  })
  return (
    <div className="viewer-reading">
      <button
        type="button"
        className="button-secondary viewer-vertical-trigger"
        aria-label={props.label}
        ref={(element: HTMLButtonElement) => {
          trigger = element
        }}
        onClick={() => history.open()}
      />
      <div className="reading-screen" hidden={screen().kind !== 'vertical'}>
        <header className="reading-header">
          <button
            type="button"
            className="reading-back"
            aria-label={props.backLabel}
            ref={(element: HTMLButtonElement) => {
              backButton = element
            }}
            onClick={() => history.back()}
          >
            <svg
              viewBox="0 0 24 24"
              width="24"
              height="24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </button>
          <span className="reading-title">{props.title}</span>
        </header>
        <div className="reading-pages" data-reading-pages=""></div>
      </div>
    </div>
  )
}
