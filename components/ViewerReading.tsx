'use client'

import {
  createMemo,
  createSignal,
  onMount,
  onCleanup,
} from '@barefootjs/client'
import {
  observeReadingLaunches,
  type ReadingPreviewLaunch,
} from '../src/share/reading-launch-client'
import { createControlsAutoHide } from '../src/share/reading-controls'
import { observeReadingFullscreen } from '../src/share/reading-fullscreen-client'
import { readingPageTitle } from '../src/share/reading-geometry'
import { observeReadingColumn } from '../src/share/reading-scroll-client'
import { READING_WINDOW_AFTER } from '../src/share/reading-window'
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
  fullscreenLabel: string
  showControlsLabel: string
  pageTitle: string
  backLabel: string
  title: string
  previewLaunch?: ReadingPreviewLaunch
}) {
  const [screen, setScreen] = createSignal<ReadingScreen>({ kind: 'viewer' })
  // A deck with no total and no end signal shows page one only (open item F).
  const [sources, setSources] = createSignal<string[]>([])
  const [mounted, setMounted] = createSignal<{
    first: number
    last: number
  } | null>(null)
  const [label, setLabel] = createSignal('')
  let pages: HTMLElement
  let trigger: HTMLButtonElement
  let fullscreenBack: HTMLButtonElement | undefined
  let toggleButton: HTMLButtonElement | undefined
  let backButton: HTMLButtonElement
  let history: ReturnType<typeof createReadingHistory>
  let effects: ReturnType<typeof createReadingScreenEffects>
  let controlsTimer: ReturnType<typeof createControlsAutoHide>
  onMount(() => {
    const port = createReadingHistoryPort(window)
    controlsTimer = createControlsAutoHide(port, () => {
      const headerHasFocus = fullscreenBack
        ?.closest('.fullscreen-header')
        ?.contains(document.activeElement)
      setScreen(nextReadingScreen(screen(), { kind: 'hide-controls' }))
      if (headerHasFocus) queueMicrotask(() => toggleButton?.focus())
    })
    effects = createReadingScreenEffects({
      observe: () => {
        const stopColumn = observeReadingColumn(pages, {
          setSources,
          setLabel,
          setMounted,
        })
        const stopLaunches =
          props.previewLaunch &&
          observeReadingLaunches(
            pages.closest<HTMLElement>('.reading-screen') ?? pages,
            props.previewLaunch,
          )
        return () => {
          stopLaunches?.()
          stopColumn()
        }
      },
      observeFullscreen: () => {
        const deck = pages
          .closest('.viewer')
          ?.querySelector<HTMLIFrameElement>('iframe#deck')
        return deck ? observeReadingFullscreen(deck) : undefined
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
    history = createReadingHistory(port, screen, (action) => {
      const next = nextReadingScreen(screen(), action)
      setScreen(next)
      effects.apply(next)
      if (next.kind === 'fullscreen' && next.controls === 'shown')
        controlsTimer.arm()
      else controlsTimer.cancel()
    })
  })
  onCleanup(() => {
    controlsTimer?.cancel()
    effects?.dispose()
    history?.dispose()
  })
  const controlsShown = createMemo(() => {
    const s = screen()
    return s.kind === 'fullscreen' && s.controls === 'shown'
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
          <button
            type="button"
            className="reading-switch"
            aria-label={props.fullscreenLabel}
            onClick={() => history.switchTo('fullscreen')}
          >
            <svg
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M3 9V3h6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6" />
            </svg>
          </button>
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
              {index + 1 >= (mounted()?.first ?? 1) &&
                index + 1 <= (mounted()?.last ?? READING_WINDOW_AFTER + 1) && (
                  <iframe
                    className="reading-frame"
                    src={props.previewLaunch ? undefined : src}
                    name={
                      props.previewLaunch
                        ? `reading-frame-${index + 1}`
                        : undefined
                    }
                    data-launch-page={
                      props.previewLaunch ? String(index + 1) : undefined
                    }
                    title={readingPageTitle(props.pageTitle, index + 1)}
                    sandbox="allow-scripts allow-same-origin"
                    allow="fullscreen"
                    referrerpolicy="no-referrer"
                    loading="lazy"
                  ></iframe>
                )}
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
      <div
        className="fullscreen-screen"
        data-controls={controlsShown() ? 'shown' : 'hidden'}
        hidden={screen().kind !== 'fullscreen'}
      >
        <header className="fullscreen-header">
          <button
            type="button"
            className="reading-back"
            aria-label={props.backLabel}
            ref={(element: HTMLButtonElement) => {
              fullscreenBack = element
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
          <button
            type="button"
            className="reading-switch"
            aria-label={props.label}
            onClick={() => history.switchTo('vertical')}
          >
            <svg
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <rect x="4" y="3" width="16" height="9" rx="1.5" />
              <path d="M4 22v-4.5a1.5 1.5 0 0 1 1.5-1.5h13a1.5 1.5 0 0 1 1.5 1.5V22" />
            </svg>
          </button>
        </header>
        <button
          type="button"
          className="fullscreen-controls-toggle"
          aria-label={props.showControlsLabel}
          ref={(element: HTMLButtonElement) => {
            toggleButton = element
          }}
          onClick={() => {
            setScreen(nextReadingScreen(screen(), { kind: 'show-controls' }))
            controlsTimer.arm()
            queueMicrotask(() => fullscreenBack?.focus())
          }}
        >
          <svg
            viewBox="0 0 24 24"
            width="22"
            height="22"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none" />
            <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
            <circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none" />
          </svg>
        </button>
      </div>
    </div>
  )
}
