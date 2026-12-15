'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { OPEN_PANEL } from '../src/share/list-title-translation'
import { watchListTitleTranslation } from '../src/share/list-title-translation-client'
import { createTranslationChoice } from '../src/share/translation-choice-client'

export function ListTitleTranslation(props: {
  target: 'ja' | 'en'
  maxSentences: number
  maxSentenceChars: number
  maxTotalChars: number
}) {
  const [shown, setShown] = createSignal(false)
  let root: HTMLElement
  let choice: ReturnType<typeof createTranslationChoice>
  let stop: (() => void) | undefined

  function currentList() {
    const next = root.nextElementSibling
    return next?.matches('[role="tabpanel"]')
      ? root.parentElement?.querySelector(OPEN_PANEL)
      : next
  }

  onMount(() => {
    const grid = currentList()
    if (!grid) return
    const timeline = grid.matches('[role="tabpanel"]')
    if (
      !timeline &&
      !grid.matches('.deck-grid, .followed-community-list, .citation-list') &&
      !grid.querySelector('.deck-card a.card-cover.compact-slide')
    )
      return
    choice = createTranslationChoice()
    stop = watchListTitleTranslation(grid, {
      timeline,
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
      data-viewer-translation=""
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
        <button
          type="button"
          className="button-secondary"
          disabled={!shown()}
          onClick={() => {
            currentList()
              ?.querySelector<HTMLAnchorElement>(
                '.deck-card a.card-title, .deck-card a.card-cover.compact-slide, .timeline-card-body a.card-cover, .citation-row a.citation-title',
              )
              ?.focus()
            choice.dispatch({ kind: 'original' })
          }}
        >
          {props.target === 'ja' ? '原文を表示' : 'Show original'}
        </button>
      </div>
    </div>
  )
}
