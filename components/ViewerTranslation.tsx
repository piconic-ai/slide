'use client'

import { Toggle } from './ui/toggle'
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
import {
  nextTranslationMark,
  nextTranslationWords,
  type TranslationMark,
  type TranslationWords,
} from '../src/share/translation-mark'
import { createTranslationChoice } from '../src/share/translation-choice-client'
import { isNewsAt, keepTold } from '../src/share/translation-told-client'
import { watchViewerText } from '../src/share/viewer-text-translation-client'
import { watchViewerTranslation } from '../src/share/viewer-translation-client'
import { parseKeptPages } from '../src/share/kept-slides'
import { TRANSLATE_MARK } from '../src/site/translate-mark'
import { IN_READERS_LANGUAGE } from '../src/share/words-switch'
import { createTranslationSource } from '../src/share/viewer-translation-source-client'
import {
  parseTranslationRequestDetail,
  READING_TRANSLATION_REQUEST_EVENT,
  READING_TRANSLATION_STATE_EVENT,
  READING_TRANSLATION_SYNC_EVENT,
  TRANSLATED_AROUND_EVENT,
  TRANSLATED_PAGE_EVENT,
  TRANSLATION_ORIGINAL_EVENT,
  TRANSLATION_SHOWN_EVENT,
} from '../src/share/viewer-translation-events'

export function ViewerTranslation(props: {
  /** Where this slide's sentences are posted for translation. */
  endpoint: string
  stream?: boolean
  /** The version of the slides on the screen, for the service to tell what they are of. */
  version?: string
  /** The reader's language. */
  target: 'ja' | 'en'
  maxSentences: number
  maxSentenceChars: number
  maxTotalChars: number
  notice: string
  pending: string
  label: string
  /** Only legacy reading frames share the main frame's hold. */
  expected: boolean
  /**
   * Whether the title, the description (F50-AC285) or a name (F50-AC313) came in the
   * reader's language, before any script.
   */
  shown?: boolean
  candidates?: NoticeText[]
}) {
  const [mark, setMark] = createSignal<TranslationMark>(
    props.shown
      ? 'on'
      : props.expected || props.candidates?.length
        ? 'place'
        : 'absent',
  )
  const [words, setWords] = createSignal<TranslationWords>('none')
  const [waiting, setWaiting] = createSignal(false)
  /** The words are seen as well, for a moment (F50-AC284). */
  const [isTelling, setTelling] = createSignal(false)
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
  let chooseAuto: (() => void) | undefined
  /** They have seen the words for as long as these stay, or pressed the mark meanwhile. */
  const told = () => {
    if (!isTelling()) return
    setTelling(false)
    keepTold()
  }
  /** From the translation to the slides' own words, or back. */
  const turn = () => {
    if (mark() !== 'off') return controls?.showOriginal()
    chooseAuto?.()
    controls?.resume()
  }

  onMount(() => {
    const viewer = root.closest('.viewer')
    if (!viewer) return
    const frame = viewer.querySelector<HTMLIFrameElement>(
      'iframe#deck[data-share]',
    )
    if (!frame) return
    const stream = props.stream === true
    const paused = () =>
      viewer.querySelector('.reading-screen:not([hidden])') !== null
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
    let picturesShown = false
    let readingShown = false
    const updateNotice = () => {
      const current = choice.read()
      const notice = viewerTranslationNotice(
        current,
        main,
        textShown || framesShown || picturesShown || readingShown,
        pending,
      )
      const next = nextTranslationMark(mark(), {
        choice: current,
        notice,
        waiting: waiting(),
      })
      setMark(next)
      const before = words()
      const now = nextTranslationWords(before, {
        mark: next,
        notice,
        isPageShown: main === 'shown',
        waiting: waiting(),
      })
      setWords(now)
      if (now === 'none') told()
      // Cut short by a wait, as after a title that came ahead, they come once more.
      else if (before !== now)
        setTelling(now === 'translated' && isNewsAt(root))
    }
    chooseAuto = () => {
      pending = new Set(resumable)
      choice.dispatch({ kind: 'auto' })
      updateNotice()
    }
    const updateWaiting = (value: boolean) => {
      setWaiting(value)
      updateNotice()
    }
    const showPicture = () => {
      picturesShown = true
      choice.dispatch({ kind: 'shown' })
      updateNotice()
    }
    viewer.addEventListener(TRANSLATED_PAGE_EVENT, showPicture, {
      signal: listeners.signal,
    })
    // One may have been there before this part of the page was at work.
    if (viewer.querySelector('.viewer-article img[data-cover] + img'))
      showPicture()
    // Names and covers around the slides turn back with them, and nothing is said of
    // these: the slides themselves may be in the reader's language already (F50-AC314).
    const showAround = () => {
      if (choiceAllowsTranslation(choice.read())) setMark('on')
    }
    viewer.addEventListener(TRANSLATED_AROUND_EVENT, showAround, {
      signal: listeners.signal,
    })
    if (viewer.querySelector(IN_READERS_LANGUAGE)) showAround()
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
          chooseAuto?.()
          readingControls?.resume(!stream && props.expected)
        }
      },
      { signal: listeners.signal },
    )
    unsubscribe = choice.subscribe((state) => {
      if (!choiceAllowsTranslation(state)) {
        textShown = false
        framesShown = false
        picturesShown = false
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
    const kept = parseKeptPages(
      viewer.querySelector('script[data-kept-translations]')?.textContent,
    )
    const source = stream
      ? createTranslationSource(
          props.endpoint,
          props.target,
          {
            caps,
            version: props.version,
            signal: listeners.signal,
            waitForMain: !!frame.contentWindow && !paused(),
          },
          kept,
        )
      : createTranslationSource(props.endpoint, props.target, undefined, kept)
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
          updateNotice()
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
      onWaiting: (value) => {
        clearTimeout(waitTimer)
        if (!value) updateWaiting(false)
        else waitTimer = setTimeout(() => updateWaiting(true), 600)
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
  })

  // The region that is read out is there, and empty, before there is anything to say:
  // one that comes with its words may go unheard.
  return (
    <div
      className="translation-mark"
      data-translation-mark=""
      data-idle={mark() === 'place' && !waiting() ? '' : undefined}
      data-waiting={waiting() ? '' : undefined}
      ref={(element: HTMLElement) => {
        root = element
      }}
    >
      <Toggle
        type="button"
        className="translation-switch"
        hidden={mark() === 'absent'}
        aria-label={props.label}
        pressed={mark() !== 'off'}
        disabled={mark() === 'place'}
        onClick={turn}
      >
        <svg viewBox="-1 -1 26 26" width="28" height="28" aria-hidden="true">
          <path d={TRANSLATE_MARK} />
        </svg>
      </Toggle>
      <span
        className={isTelling() ? 'translation-words' : 'visually-hidden'}
        role="status"
        aria-live="polite"
        onAnimationEnd={told}
      >
        {words() === 'waiting'
          ? props.pending
          : words() === 'translated'
            ? props.notice
            : ''}
      </span>
    </div>
  )
}
