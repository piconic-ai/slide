'use client'

import { Button } from './ui/button'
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
import {
  observeReadingFullscreen,
  turnReadingDeck,
} from '../src/share/reading-fullscreen-client'
import { loadReadingFrame } from '../src/share/reading-frame-client'
import { readingPageTitle } from '../src/share/reading-geometry'
import { readingSwitchView } from '../src/share/reading-translation-switch'
import { VERTICAL_MARK } from '../src/share/slide-marks'
import { INITIAL_TRANSLATION_CHOICE } from '../src/share/translation-choice'
import { watchReadingTitle } from '../src/share/viewer-text-translation-client'
import {
  HOLD_ATTRIBUTE,
  HOLD_STARTED,
} from '../src/share/viewer-translation-hold'
import {
  parseTranslationStateDetail,
  READING_TRANSLATION_CLOSED_EVENT,
  READING_TRANSLATION_POSITION_EVENT,
  READING_TRANSLATION_REQUEST_EVENT,
  READING_TRANSLATION_STATE_EVENT,
  READING_TRANSLATION_SYNC_EVENT,
  TRANSLATION_ORIGINAL_EVENT,
  TRANSLATION_SHOWN_EVENT,
} from '../src/share/viewer-translation-events'
import { observeReadingColumn } from '../src/share/reading-scroll-client'
import { READING_WINDOW_AFTER } from '../src/share/reading-window'
import { createReadingHistory } from '../src/share/reading-history'
import { holdAtEdges } from '../src/share/window-edges-client'
import {
  createReadingHistoryPort,
  createReadingScreenEffects,
} from '../src/share/reading-screen-client'
import {
  nextReadingScreen,
  type ReadingScreen,
} from '../src/share/reading-screen'

function isFrame(element: HTMLElement): element is HTMLIFrameElement {
  return element.tagName === 'IFRAME'
}

export function ViewerReading(props: {
  label: string
  fullscreenLabel: string
  menuLabel: string
  originalLabel: string
  translation?: { label: string; notice: string }
  translationExpected: boolean
  menuBackLabel: string
  menuVerticalLabel: string
  pagingShowLabel: string
  pagingHideLabel: string
  previousLabel: string
  nextLabel: string
  pageTitle: string
  backLabel: string
  title: string
  previewLaunch?: ReadingPreviewLaunch
}) {
  const [screen, setScreen] = createSignal<ReadingScreen>({ kind: 'viewer' })
  // A deck with no total and no end signal shows page one only (open item F).
  const [sources, setSources] = createSignal<string[]>([])
  const [mounted, setMounted] = createSignal<readonly number[] | null>(null)
  const [label, setLabel] = createSignal('')
  const [title, setTitle] = createSignal(props.title)
  let readingTitle: HTMLElement | undefined
  let stopTitle: (() => void) | undefined
  const [translated, setTranslated] = createSignal(false)
  const [translation, setTranslation] = createSignal({
    choice: INITIAL_TRANSLATION_CHOICE.kind,
    readingShown: false,
    everShown: false,
  })
  const switchView = createMemo(() =>
    readingSwitchView({
      enabled: props.translation !== undefined,
      ...translation(),
    }),
  )
  const pressed = createMemo(() => {
    const view = switchView()
    return view.button === 'shown' && view.pressed
  })
  const notice = createMemo(() => {
    const view = switchView()
    if (view.button !== 'shown' || !view.notice) return ''
    return props.translation?.notice ?? ''
  })
  let listeners: AbortController | undefined
  let pages: HTMLElement
  let trigger: HTMLButtonElement
  let firstItem: HTMLButtonElement | undefined
  let menuButton: HTMLButtonElement | undefined
  let backButton: HTMLButtonElement
  let history: ReturnType<typeof createReadingHistory> | undefined
  let effects: ReturnType<typeof createReadingScreenEffects>
  onMount(() => {
    listeners = new AbortController()
    if (props.translation && readingTitle)
      stopTitle = watchReadingTitle(readingTitle, setTitle)
    const viewer = pages.closest('.viewer')
    viewer?.addEventListener(
      READING_TRANSLATION_STATE_EVENT,
      (event) => {
        if (event.target !== viewer || !(event instanceof CustomEvent)) return
        const state = parseTranslationStateDetail(event.detail)
        if (!state) return
        setTranslation({
          choice: state.choice.kind,
          readingShown: state.readingShown,
          everShown:
            translation().everShown ||
            state.choice.kind === 'auto-seen' ||
            state.readingShown,
        })
      },
      { signal: listeners.signal },
    )
    document.addEventListener(
      TRANSLATION_SHOWN_EVENT,
      (event) =>
        setTranslated(event instanceof CustomEvent && event.detail === true),
      { signal: listeners.signal },
    )
    const port = createReadingHistoryPort(window)
    effects = createReadingScreenEffects({
      observe: () => {
        viewer?.dispatchEvent(new Event(READING_TRANSLATION_SYNC_EVENT))
        const stopColumn = observeReadingColumn(pages, {
          setSources,
          setLabel,
          setMounted,
          onPosition(detail) {
            document.dispatchEvent(
              new CustomEvent(READING_TRANSLATION_POSITION_EVENT, { detail }),
            )
          },
        })
        const stopLaunches =
          props.previewLaunch &&
          observeReadingLaunches(
            pages.closest<HTMLElement>('.reading-screen') ?? pages,
            props.previewLaunch,
          )
        return () => {
          document.dispatchEvent(
            new CustomEvent(READING_TRANSLATION_CLOSED_EVENT),
          )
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
      setFullscreenClass: (on) => {
        const { classList } = document.documentElement
        if (classList.contains('reading-fullscreen') === on) return
        classList.toggle('reading-fullscreen', on)
        holdAtEdges(on ? 'stage' : 'page')
      },
      resetScroll: () => {
        pages.scrollTop = 0
      },
      setSources,
      setOpenClass: (open) => {
        document.documentElement.classList.toggle('reading-open', open)
        // Not the grey that its pages lie on, which Safari finds at the lower edge.
        if (open) holdAtEdges('page')
      },
      focus: (target) =>
        queueMicrotask(() => {
          if (target === 'fullscreen-menu') menuButton?.focus()
          else (target === 'back' ? backButton : trigger).focus()
        }),
    })
    history = createReadingHistory(port, screen, (action) => {
      const next = nextReadingScreen(screen(), action)
      setScreen(next)
      effects.apply(next)
    })
  })
  onCleanup(() => {
    stopTitle?.()
    listeners?.abort()
    effects?.dispose()
    history?.dispose()
  })
  const menuOpen = createMemo(() => {
    const s = screen()
    return s.kind === 'fullscreen' && s.menu === 'open'
  })
  const pagingShown = createMemo(() => {
    const s = screen()
    return s.kind === 'fullscreen' && s.paging === 'shown'
  })
  const closeMenu = (kind: 'close-menu' | 'toggle-paging') => {
    setScreen(nextReadingScreen(screen(), { kind }))
    queueMicrotask(() => menuButton?.focus())
  }
  const toggleMenu = () => {
    if (menuOpen()) return closeMenu('close-menu')
    setScreen(nextReadingScreen(screen(), { kind: 'open-menu' }))
    queueMicrotask(() => firstItem?.focus())
  }
  const toggleTranslation = () => {
    const view = switchView()
    if (view.button !== 'shown') return
    pages.closest('.viewer')?.dispatchEvent(
      new CustomEvent(READING_TRANSLATION_REQUEST_EVENT, {
        bubbles: false,
        detail: { kind: view.pressed ? 'original' : 'auto' },
      }),
    )
  }
  return (
    <div className="viewer-reading">
      <Button
        type="button"
        variant="outline"
        className="viewer-vertical-trigger"
        aria-label={props.label}
        ref={(element: HTMLButtonElement) => {
          trigger = element
        }}
        onClick={() => history?.open()}
      >
        <svg className="screen-mark" viewBox="0 0 28 28" aria-hidden="true">
          <path d={VERTICAL_MARK} />
        </svg>
      </Button>
      <div className="reading-screen" hidden={screen().kind !== 'vertical'}>
        <header className="reading-header">
          <button
            type="button"
            className="reading-back"
            aria-label={props.backLabel}
            ref={(element: HTMLButtonElement) => {
              backButton = element
            }}
            onClick={() => history?.back()}
          >
            <svg
              viewBox="0 0 24 24"
              width="24"
              height="24"
              fill="none"
              stroke="currentColor"
              stroke-width="3"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </button>
          <span
            className="reading-title"
            ref={(element: HTMLElement) => {
              readingTitle = element
            }}
          >
            {title()}
          </span>
          <button
            type="button"
            className="reading-switch"
            aria-label={props.fullscreenLabel}
            onClick={() => history?.switchTo('fullscreen')}
          >
            <svg
              viewBox="0 0 28 28"
              width="28"
              height="28"
              fill="none"
              stroke="currentColor"
              stroke-width="2.6"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M4.5 10V4.5H10 M18 4.5h5.5V10 M23.5 18v5.5H18 M10 23.5H4.5V18" />
            </svg>
          </button>
          {props.translation && (
            <div className="reading-translation-slot">
              <button
                type="button"
                className="reading-translation-button"
                hidden={switchView().button !== 'shown'}
                aria-label={props.translation.label}
                aria-pressed={pressed() ? 'true' : 'false'}
                onClick={toggleTranslation}
              >
                <svg
                  viewBox="-1 -1 26 26"
                  width="28"
                  height="28"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.4"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="m5 8 6 6 M4 14l6-6 2-3 M2 5h12 M7 2h1" />
                  <path d="m22 22-5-10-5 10 M14 18h6" />
                </svg>
              </button>
            </div>
          )}
        </header>
        <div
          className="reading-pages"
          data-reading-pages=""
          ref={(element: HTMLElement) => {
            pages = element
          }}
        >
          {props.translation && (
            <div className="reading-translation-notice">{notice()}</div>
          )}
          {sources().map((src, index) => (
            <div className="reading-page" key={index + 1}>
              {(mounted()?.includes(index + 1) ??
                index + 1 <= READING_WINDOW_AFTER + 1) && (
                <iframe
                  className="reading-frame"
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
                  ref={(frame: HTMLElement) => {
                    if (!isFrame(frame)) return
                    // Set once here: a bound src attribute is set again after
                    // the frame is inserted, which is a second navigation.
                    if (
                      props.previewLaunch ||
                      frame.getAttribute('src') === src
                    )
                      return
                    if (
                      props.translationExpected &&
                      translation().choice !== 'original'
                    ) {
                      frame.removeAttribute(HOLD_STARTED)
                      frame.setAttribute(HOLD_ATTRIBUTE, '')
                      // Start the CSS deadline even if the translation watcher never starts.
                      const onLoad = () => {
                        if (frame.contentDocument?.URL === 'about:blank') return
                        frame.removeEventListener('load', onLoad)
                        if (
                          frame.hasAttribute(HOLD_ATTRIBUTE) &&
                          !frame.hasAttribute(HOLD_STARTED)
                        )
                          frame.setAttribute(HOLD_STARTED, '')
                      }
                      frame.addEventListener('load', onLoad)
                    }
                    loadReadingFrame(frame, src)
                  }}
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
        data-menu={menuOpen() ? 'open' : 'closed'}
        data-paging={pagingShown() ? 'shown' : 'hidden'}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key === 'Escape' && menuOpen()) closeMenu('close-menu')
        }}
        hidden={screen().kind !== 'fullscreen'}
      >
        <div
          className="fullscreen-backdrop"
          hidden={!menuOpen()}
          onClick={() => closeMenu('close-menu')}
        ></div>
        <button
          type="button"
          className="fullscreen-menu-button"
          aria-label={props.menuLabel}
          aria-haspopup="menu"
          aria-expanded={menuOpen() ? 'true' : 'false'}
          ref={(element: HTMLButtonElement) => {
            menuButton = element
          }}
          onClick={toggleMenu}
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
        <div
          className="fullscreen-menu"
          role="menu"
          aria-label={props.menuLabel}
          hidden={!menuOpen()}
        >
          <button
            type="button"
            role="menuitem"
            ref={(element: HTMLButtonElement) => {
              firstItem = element
            }}
            onClick={() => history?.back()}
          >
            {props.menuBackLabel}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => history?.switchTo('vertical')}
          >
            {props.menuVerticalLabel}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => closeMenu('toggle-paging')}
          >
            {pagingShown() ? props.pagingHideLabel : props.pagingShowLabel}
          </button>
          <button
            type="button"
            role="menuitem"
            hidden={!translated()}
            onClick={() => {
              document.dispatchEvent(new Event(TRANSLATION_ORIGINAL_EVENT))
              closeMenu('close-menu')
            }}
          >
            {props.originalLabel}
          </button>
        </div>
        <div className="fullscreen-turns" hidden={!pagingShown()}>
          <button
            type="button"
            className="fullscreen-turn"
            aria-label={props.previousLabel}
            onClick={() => turnReadingDeck(pages, 'previous')}
          >
            <svg
              viewBox="0 0 24 24"
              width="24"
              height="24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.6"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </button>
          <button
            type="button"
            className="fullscreen-turn"
            aria-label={props.nextLabel}
            onClick={() => turnReadingDeck(pages, 'next')}
          >
            <svg
              viewBox="0 0 24 24"
              width="24"
              height="24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.6"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  )
}
