'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { watchViewerTranslation } from '../src/share/viewer-translation-client'
import { answerTranslationSettled } from '../src/share/viewer-translation-settle-client'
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
  original: string
}) {
  const [shown, setShown] = createSignal(false)
  let root: HTMLElement
  let controls: ReturnType<typeof watchViewerTranslation> | undefined
  let observer: MutationObserver | undefined
  let listeners: AbortController | undefined
  let deck: HTMLIFrameElement | undefined
  let stopSettling: (() => void) | undefined
  const reading = () => document.querySelector('.reading-screen')
  const paused = () =>
    document.querySelector('.reading-screen:not([hidden])') !== null

  onMount(() => {
    const frame = root
      .closest('.stage')
      ?.querySelector<HTMLIFrameElement>('iframe#deck[data-share]')
    if (!frame) return
    deck = frame
    // The end card waits for a page that is still being translated.
    const viewer = frame.closest('.viewer')
    if (viewer) stopSettling = answerTranslationSettled(viewer, frame)
    listeners = new AbortController()
    document.addEventListener(
      TRANSLATION_ORIGINAL_EVENT,
      () => controls?.showOriginal(),
      { signal: listeners.signal },
    )
    controls = watchViewerTranslation(frame, {
      endpoint: props.endpoint,
      target: props.target,
      label: props.notice,
      caps: {
        maxSentences: props.maxSentences,
        maxSentenceChars: props.maxSentenceChars,
        maxTotalChars: props.maxTotalChars,
      },
      paused,
      onShown: (value) => {
        setShown(value)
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
    listeners?.abort()
    observer?.disconnect()
    controls?.dispose()
    stopSettling?.()
  })

  return (
    <div
      role="status"
      aria-live="polite"
      data-viewer-translation=""
      ref={(element: HTMLElement) => {
        root = element
      }}
    >
      <div className="viewer-notice" hidden={!shown()}>
        <p>{props.notice}</p>
        <button
          type="button"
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
