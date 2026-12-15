'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { listenReadingTranslation } from '../src/share/reading-translation-listen-client'
import { watchViewerTranslation } from '../src/share/viewer-translation-client'
import { createTranslationSource } from '../src/share/viewer-translation-source-client'
import { answerTranslationSettled } from '../src/share/viewer-translation-settle-client'
import { HOLD_ATTRIBUTE } from '../src/share/viewer-translation-hold'
import {
  TRANSLATION_ORIGINAL_EVENT,
  TRANSLATION_SHOWN_EVENT,
} from '../src/share/viewer-translation-events'

export function ViewerTranslation(props: {
  /** Where this slide's sentences are posted for translation. */
  endpoint: string
  /** The reader's language. */
  target: 'ja' | 'en'
  maxSentences: number
  maxSentenceChars: number
  maxTotalChars: number
  notice: string
  pending: string
  original: string
  /** The server expects a translation: the row under the slides is kept from the start. */
  expected: boolean
}) {
  const [shown, setShown] = createSignal(false)
  const [waiting, setWaiting] = createSignal(false)
  const [expected, setExpected] = createSignal(props.expected)
  let waitTimer: ReturnType<typeof setTimeout> | undefined
  let root: HTMLElement
  let controls: ReturnType<typeof watchViewerTranslation> | undefined
  let readingControls: ReturnType<typeof listenReadingTranslation> | undefined
  let observer: MutationObserver | undefined
  let listeners: AbortController | undefined
  let deck: HTMLIFrameElement | undefined
  let settling: ReturnType<typeof answerTranslationSettled> | undefined
  const reading = () => document.querySelector('.reading-screen')
  const paused = () =>
    document.querySelector('.reading-screen:not([hidden])') !== null

  onMount(() => {
    const frame = document.querySelector<HTMLIFrameElement>(
      'iframe#deck[data-share]',
    )
    if (!frame) return
    deck = frame
    // The end card waits for a page that is still being translated.
    const viewer = frame.closest('.viewer')
    if (viewer)
      settling = answerTranslationSettled(
        viewer,
        frame.hasAttribute(HOLD_ATTRIBUTE),
      )
    listeners = new AbortController()
    document.addEventListener(
      TRANSLATION_ORIGINAL_EVENT,
      () => controls?.showOriginal(),
      { signal: listeners.signal },
    )
    const source = createTranslationSource(props.endpoint, props.target)
    const caps = {
      maxSentences: props.maxSentences,
      maxSentenceChars: props.maxSentenceChars,
      maxTotalChars: props.maxTotalChars,
    }
    readingControls = listenReadingTranslation(
      document,
      () => viewer?.querySelector<HTMLElement>('.reading-pages') ?? null,
      { source, target: props.target, caps },
      paused(),
    )
    controls = watchViewerTranslation(frame, {
      source,
      target: props.target,
      label: props.notice,
      caps,
      paused,
      // A short wait goes unsaid: only a wait that lasts says it is translating.
      onTranslating: (value) => settling?.set(value),
      onWaiting: (value) => {
        clearTimeout(waitTimer)
        if (!value) setWaiting(false)
        else waitTimer = setTimeout(() => setWaiting(true), 600)
      },
      onShown: (value) => {
        setShown(value)
        // No translation to say: give the row back.
        if (!value) setExpected(false)
        document.dispatchEvent(
          new CustomEvent(TRANSLATION_SHOWN_EVENT, { detail: value }),
        )
      },
    })
    // The slides tell a page only once, so ask again when the vertical screen closes.
    const screen = reading()
    if (!screen) return
    observer = new MutationObserver(() => {
      if (!paused()) controls?.resume()
    })
    observer.observe(screen, { attributes: true, attributeFilter: ['hidden'] })
  })
  onCleanup(() => {
    clearTimeout(waitTimer)
    listeners?.abort()
    observer?.disconnect()
    readingControls?.dispose()
    controls?.dispose()
    settling?.stop()
  })

  return (
    <div
      role="status"
      aria-live="polite"
      data-viewer-translation=""
      hidden={!expected() && !shown() && !waiting()}
      ref={(element: HTMLElement) => {
        root = element
      }}
    >
      <div
        className="viewer-notice"
        aria-hidden={!shown() && !waiting() ? 'true' : 'false'}
        data-idle={!shown() && !waiting() ? '' : undefined}
      >
        <p>
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <path d="m5 8 6 6" />
            <path d="m4 14 6-6 2-3" />
            <path d="M2 5h12" />
            <path d="M7 2h1" />
            <path d="m22 22-5-10-5 10" />
            <path d="M14 18h6" />
          </svg>
          <span>{waiting() ? props.pending : props.notice}</span>
        </p>
        <button
          type="button"
          hidden={waiting()}
          className="button-secondary"
          onClick={() => {
            controls?.showOriginal()
            // The notice hides with this button, so keep the focus on the slides.
            deck?.focus()
          }}
        >
          {props.original}
        </button>
      </div>
    </div>
  )
}
