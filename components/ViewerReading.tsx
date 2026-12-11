'use client'

import { createSignal, onMount, onCleanup } from '@barefootjs/client'
import {
  readingPageSources,
  readingPageTitle,
} from '../src/share/reading-geometry'
import { observeReadingScroll } from '../src/share/reading-scroll-client'
import { observeReadingPages } from '../src/share/reading-pages-client'
import { createReadingHistory } from '../src/share/reading-history'
import { createReadingHistoryPort } from '../src/share/reading-screen-client'
import {
  nextReadingScreen,
  type ReadingScreen,
} from '../src/share/reading-screen'

export function ViewerReading(props: {
  label: string
  pageTitle: string
  backLabel: string
  title: string
}) {
  const [screen, setScreen] = createSignal<ReadingScreen>({ kind: 'viewer' })
  const [sources, setSources] = createSignal<string[]>([])
  const [label, setLabel] = createSignal('')
  let pages: HTMLElement
  let unsubscribe: (() => void) | undefined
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
        if (open) {
          let total: number | null = null
          const stopPages = observeReadingPages(pages, ({ url, count }) => {
            total = count
            // Show only page one until the handling of decks without a total is decided.
            setSources(readingPageSources(url, count ?? 1))
          })
          pages.scrollTop = 0
          const stopScroll = observeReadingScroll(pages, () => total, setLabel)
          unsubscribe = () => {
            stopScroll()
            stopPages?.()
          }
        } else {
          unsubscribe?.()
          setLabel('')
          setSources([])
        }
        document.documentElement.classList.toggle('reading-open', open)
        queueMicrotask(() => (open ? backButton : trigger).focus())
      },
    )
  })
  onCleanup(() => {
    unsubscribe?.()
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
        <div
          className="reading-pages"
          data-reading-pages=""
          ref={(element: HTMLElement) => {
            pages = element
          }}
        >
          {sources().map((src, index) => (
            <div className="reading-page" key={index + 1}>
              <iframe
                className="reading-frame"
                src={src}
                title={readingPageTitle(props.pageTitle, index + 1)}
                sandbox="allow-scripts allow-same-origin"
                allow="fullscreen"
                referrerpolicy="no-referrer"
                loading="lazy"
              ></iframe>
            </div>
          ))}
        </div>
        <div
          className="reading-page-number"
          hidden={label() === ''}
          aria-hidden="true"
        >
          {label()}
        </div>
      </div>
    </div>
  )
}
