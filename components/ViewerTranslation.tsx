'use client'

import { Button } from './ui/button'
import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { watchArticleFrameTranslation } from '../src/articles/article-frame-translation-client'
import { watchArticleTranslation } from '../src/articles/article-translation-client'
import { listenReadingTranslation } from '../src/share/reading-translation-listen-client'
import {
  choiceAllowsTranslation,
  type TranslationChoiceEvent,
} from '../src/share/translation-choice'
import {
  type NoticeState,
  type NoticeText,
  viewerTranslationNotice,
} from '../src/share/viewer-translation-notice'
import { createTranslationChoice } from '../src/share/translation-choice-client'
import { watchViewerText } from '../src/share/viewer-text-translation-client'
import { watchViewerTranslation } from '../src/share/viewer-translation-client'
import { createTranslationSource } from '../src/share/viewer-translation-source-client'
import { answerTranslationSettled } from '../src/share/viewer-translation-settle-client'
import { HOLD_ATTRIBUTE } from '../src/share/viewer-translation-hold'
import {
  parseTranslationRequestDetail,
  READING_TRANSLATION_REQUEST_EVENT,
  READING_TRANSLATION_STATE_EVENT,
  READING_TRANSLATION_SYNC_EVENT,
  TRANSLATION_ORIGINAL_EVENT,
  TRANSLATION_SHOWN_EVENT,
} from '../src/share/viewer-translation-events'

export function ViewerTranslation(props: {
  /** Where this slide's sentences are posted for translation. */
  endpoint: string
  stream?: boolean
  /** The reader's language. */
  target: 'ja' | 'en'
  maxSentences: number
  maxSentenceChars: number
  maxTotalChars: number
  notice: string
  pending: string
  original: string
  /** Only legacy reading frames share the main frame's hold. */
  expected: boolean
  candidates?: NoticeText[]
}) {
  const [rowState, setRowState] = createSignal<NoticeState>(
    props.expected || props.candidates?.length ? 'reserved' : 'hidden',
  )
  const [waiting, setWaiting] = createSignal(false)
  let waitTimer: ReturnType<typeof setTimeout> | undefined
  let root: HTMLElement
  let controls: ReturnType<typeof watchViewerTranslation> | undefined
  let readingControls: ReturnType<typeof listenReadingTranslation> | undefined
  let observer: MutationObserver | undefined
  let listeners: AbortController | undefined
  let unsubscribe: (() => void) | undefined
  let stopText: (() => void) | undefined
  let stopArticle: (() => void) | undefined
  let stopArticleFrames: (() => void) | undefined
  let deck: HTMLIFrameElement | undefined
  let settling: ReturnType<typeof answerTranslationSettled> | undefined

  onMount(() => {
    const viewer = root.closest('.viewer')
    if (!viewer) return
    const frame = viewer.querySelector<HTMLIFrameElement>(
      'iframe#deck[data-share]',
    )
    if (!frame) return
    deck = frame
    const stream = props.stream === true
    const paused = () =>
      viewer.querySelector('.reading-screen:not([hidden])') !== null
    // The end card waits for a page that is still being translated.
    settling = answerTranslationSettled(
      viewer,
      stream ? props.expected : frame.hasAttribute(HOLD_ATTRIBUTE),
    )
    listeners = new AbortController()
    document.addEventListener(
      TRANSLATION_ORIGINAL_EVENT,
      (event) => {
        if (event.target === document) controls?.showOriginal()
      },
      { signal: listeners.signal },
    )
    viewer.addEventListener(
      TRANSLATION_ORIGINAL_EVENT,
      (event) => {
        if (event.target === viewer) controls?.showOriginal()
      },
      { signal: listeners.signal },
    )
    const choice = createTranslationChoice()
    let main: NoticeState = props.expected ? 'reserved' : 'hidden'
    let pending = new Set(props.candidates)
    let resumable: NoticeText[] = []
    let textShown = false
    let framesShown = false
    const updateNotice = () => {
      setRowState(
        viewerTranslationNotice(
          choice.read(),
          main,
          textShown || framesShown,
          pending,
        ),
      )
    }
    // A second 'shown' need not change the shared choice.
    const textChoice = {
      ...choice,
      dispatch(event: TranslationChoiceEvent) {
        if (event.kind === 'shown') {
          textShown = true
          updateNotice()
        }
        choice.dispatch(event)
      },
    }
    let readingShown = false
    const notify = () => {
      viewer.dispatchEvent(
        new CustomEvent(READING_TRANSLATION_STATE_EVENT, {
          detail: { kind: choice.read().kind, readingShown },
        }),
      )
    }
    viewer.addEventListener(
      READING_TRANSLATION_SYNC_EVENT,
      (event) => {
        if (event.target === viewer) notify()
      },
      { signal: listeners.signal },
    )
    viewer.addEventListener(
      READING_TRANSLATION_REQUEST_EVENT,
      (event) => {
        if (event.target !== viewer || !(event instanceof CustomEvent)) return
        const request = parseTranslationRequestDetail(event.detail)
        if (!request || !paused()) return
        if (request.kind === 'original') {
          if (choiceAllowsTranslation(choice.read())) controls?.showOriginal()
        } else if (
          request.kind === 'auto' &&
          choice.read().kind === 'original'
        ) {
          pending = new Set(resumable)
          choice.dispatch(request)
          updateNotice()
          readingControls?.resume(!stream && props.expected)
        }
      },
      { signal: listeners.signal },
    )
    unsubscribe = choice.subscribe((state) => {
      if (!choiceAllowsTranslation(state)) {
        textShown = false
        framesShown = false
        updateNotice()
        readingShown = false
        readingControls?.stop()
      }
      notify()
    })
    notify()
    const caps = {
      maxSentences: props.maxSentences,
      maxSentenceChars: props.maxSentenceChars,
      maxTotalChars: props.maxTotalChars,
    }
    const source = stream
      ? createTranslationSource(props.endpoint, props.target, {
          caps,
          signal: listeners.signal,
          waitForMain: !!frame.contentWindow && !paused(),
        })
      : createTranslationSource(props.endpoint, props.target)
    const textOptions = {
      source,
      choice: textChoice,
      caps,
      target: props.target,
      onUntranslated(target: NoticeText) {
        if (pending.delete(target)) updateNotice()
      },
    }
    stopText = watchViewerText(viewer, textOptions)
    stopArticle = watchArticleTranslation(viewer, textOptions)
    stopArticleFrames = watchArticleFrameTranslation(viewer, {
      source,
      stream: stream ? source : undefined,
      choice,
      caps,
      target: props.target,
      onNotice(state) {
        framesShown = state === 'shown'
        if (state === 'hidden') pending.delete('article-frame')
        if (
          state === 'reserved' &&
          props.candidates?.includes('article-frame')
        ) {
          pending.add('article-frame')
        }
        if (framesShown) choice.dispatch({ kind: 'shown' })
        updateNotice()
      },
    })
    // Frames report their current boxes again on resume. Text watchers are fixed at setup.
    resumable = [...pending].filter((target) => target !== 'article-frame')
    readingControls = listenReadingTranslation(
      document,
      () => viewer.querySelector<HTMLElement>('.reading-pages'),
      {
        source,
        target: props.target,
        caps,
        allowsTranslation: () => choiceAllowsTranslation(choice.read()),
        onShown: () => {
          const state = choice.read()
          if (readingShown || !paused() || !choiceAllowsTranslation(state))
            return
          readingShown = true
          if (state.kind === 'auto-seen') notify()
          else choice.dispatch({ kind: 'shown' })
        },
        onClosed: () => {
          if (!readingShown) return
          readingShown = false
          notify()
        },
      },
      paused(),
    )
    controls = watchViewerTranslation(frame, {
      choice,
      source,
      stream,
      target: props.target,
      label: props.notice,
      caps,
      paused,
      onExpected: (previouslyShown) => {
        if (stream && !props.expected && !previouslyShown) return
        if (main === 'hidden') main = 'reserved'
        updateNotice()
      },
      // A short wait goes unsaid: only a wait that lasts says it is translating.
      onTranslating: (value) => settling?.set(value),
      onWaiting: (value) => {
        clearTimeout(waitTimer)
        if (!value) setWaiting(false)
        else waitTimer = setTimeout(() => setWaiting(true), 600)
      },
      onShown: (value) => {
        main = value ? 'shown' : 'hidden'
        updateNotice()
        document.dispatchEvent(
          new CustomEvent(TRANSLATION_SHOWN_EVENT, { detail: value }),
        )
      },
    })
    // The slides tell a page only once, so ask again when the vertical screen closes.
    const screen = viewer.querySelector('.reading-screen')
    if (!screen) return
    observer = new MutationObserver(() => {
      if (paused()) controls?.pause()
      else controls?.resume()
    })
    observer.observe(screen, { attributes: true, attributeFilter: ['hidden'] })
  })
  onCleanup(() => {
    clearTimeout(waitTimer)
    listeners?.abort()
    unsubscribe?.()
    stopText?.()
    stopArticle?.()
    stopArticleFrames?.()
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
      hidden={rowState() === 'hidden' && !waiting()}
      ref={(element: HTMLElement) => {
        root = element
      }}
    >
      <div
        className="viewer-notice"
        aria-hidden={rowState() !== 'shown' && !waiting() ? 'true' : 'false'}
        data-idle={rowState() !== 'shown' && !waiting() ? '' : undefined}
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
        <Button
          type="button"
          hidden={waiting()}
          variant="outline"
          onClick={() => {
            controls?.showOriginal()
            // The notice hides with this button, so keep the focus on the slides.
            deck?.focus()
          }}
        >
          {props.original}
        </Button>
      </div>
    </div>
  )
}
