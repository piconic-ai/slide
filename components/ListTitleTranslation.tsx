'use client'

import { Button } from './ui/button'
import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { watchListTitleTranslation } from '../src/share/list-title-translation-client'
import { createTranslationChoice } from '../src/share/translation-choice-client'
import { TRANSLATION_ORIGINAL_EVENT } from '../src/share/viewer-translation-events'

/** The same for the lists under the slides, with a line over them (F50-AC305). */
export function ListTitleTranslation(props: {
  target: 'ja' | 'en'
  maxSentences: number
  maxSentenceChars: number
  maxTotalChars: number
}) {
  const [shown, setShown] = createSignal(false)
  let root: HTMLElement | undefined
  let choice: ReturnType<typeof createTranslationChoice> | undefined
  let stop: (() => void) | undefined

  onMount(() => {
    const page = root?.closest('.viewer')
    const notice = root?.firstElementChild
    if (!page || !notice) return
    choice = createTranslationChoice()
    stop = watchListTitleTranslation(page, {
      page,
      mode: { kind: 'viewer', notice },
      choice,
      onShown: setShown,
      target: props.target,
      caps: {
        maxSentences: props.maxSentences,
        maxSentenceChars: props.maxSentenceChars,
        maxTotalChars: props.maxTotalChars,
      },
    })
  })
  onCleanup(() => {
    stop?.()
  })

  return (
    <div
      role="status"
      aria-live="polite"
      hidden
      ref={(element: HTMLElement) => {
        root = element
      }}
    >
      <div
        className="viewer-notice"
        aria-hidden={shown() ? 'false' : 'true'}
        data-idle={shown() ? undefined : ''}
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
          <span>
            {props.target === 'ja' ? '自動翻訳です' : 'Auto-translated'}
          </span>
        </p>
        <Button
          type="button"
          variant="outline"
          disabled={!shown()}
          onClick={() => {
            const page = root?.closest('.viewer')
            page
              ?.querySelector<HTMLAnchorElement>(
                '[data-reader-lists] .deck-card a.card-title',
              )
              ?.focus()
            page?.dispatchEvent(new Event(TRANSLATION_ORIGINAL_EVENT))
            choice?.dispatch({ kind: 'original' })
          }}
        >
          {props.target === 'ja' ? '原文を表示' : 'Show original'}
        </Button>
      </div>
    </div>
  )
}
