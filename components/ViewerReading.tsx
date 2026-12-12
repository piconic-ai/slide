'use client'

import { createSignal, onMount, onCleanup } from '@barefootjs/client'
import { observeReadingFullscreen } from '../src/share/reading-fullscreen-client'
import { readingPageTitle } from '../src/share/reading-geometry'
import { observeReadingColumn } from '../src/share/reading-scroll-client'
import { createReadingHistory } from '../src/share/reading-history'
import {
  createReadingHistoryPort,
  createReadingScreenEffects,
} from '../src/share/reading-screen-client'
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
  let trigger: HTMLButtonElement
  let fullscreenBack: HTMLButtonElement | undefined
  let backButton: HTMLButtonElement
  let history: ReturnType<typeof createReadingHistory>
  let effects: ReturnType<typeof createReadingScreenEffects>
  onMount(() => {
    effects = createReadingScreenEffects({
      observe: () => observeReadingColumn(pages, { setSources, setLabel }),
      observeFullscreen: () => {
        const deck = pages
          .closest('.viewer')
          ?.querySelector<HTMLIFrameElement>('iframe#deck')
        return deck
          ? observeReadingFullscreen(deck, {
              onTap: () =>
                setScreen(
                  nextReadingScreen(screen(), { kind: 'toggle-controls' }),
                ),
            })
          : undefined
      },
      setFullscreenClass: (on) =>
        document.documentElement.classList.toggle('reading-fullscreen', on),
      resetScroll: () => {
        pages.scrollTop = 0
      },
      setSources,
      setOpenClass: (open) =>
        document.documentElement.classList.toggle('reading-open', open),
      focus: (target) =>
        queueMicrotask(() => {
          if (target === 'fullscreen-back') fullscreenBack?.focus()
          else (target === 'back' ? backButton : trigger).focus()
        }),
    })
    history = createReadingHistory(
      createReadingHistoryPort(window),
      screen,
      (action) => {
        const next = nextReadingScreen(screen(), action)
        setScreen(next)
        effects.apply(next)
      },
    )
  })
  onCleanup(() => {
    effects?.dispose()
    history?.dispose()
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
