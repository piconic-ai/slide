'use client'

import { onCleanup, onMount } from '@barefootjs/client'
import { LIST_PANEL, OPEN_PANEL } from '../src/share/list-title-translation'
import { watchListTitleTranslation } from '../src/share/list-title-translation-client'
import { askForWords } from '../src/share/own-words-client'
import { createTranslationChoice } from '../src/share/translation-choice-client'

/**
 * Has the titles that the list after it shows as text in the reader's language
 * (F50-AC292), for as long as the page is not wanted in its own words (F50-AC303).
 */
export function ListTitles(props: {
  target: 'ja' | 'en'
  maxSentences: number
  maxSentenceChars: number
  maxTotalChars: number
}) {
  let marker: HTMLElement
  let stop: (() => void) | undefined
  onMount(() => {
    const page = marker.closest('main')
    const next = marker.nextElementSibling
    const grid = next?.matches(LIST_PANEL)
      ? marker.parentElement?.querySelector(OPEN_PANEL)
      : next
    if (!page || !grid) return
    const timeline = grid.matches(LIST_PANEL)
    if (
      !timeline &&
      !grid.matches('.deck-grid, .citation-list') &&
      !grid.querySelector('.deck-card a.card-cover.compact-slide')
    )
      return
    stop = watchListTitleTranslation(grid, {
      page,
      mode: timeline ? 'timeline' : 'list',
      choice: createTranslationChoice(),
      target: props.target,
      caps: {
        maxSentences: props.maxSentences,
        maxSentenceChars: props.maxSentenceChars,
        maxTotalChars: props.maxTotalChars,
      },
    })
    askForWords(page)
  })
  onCleanup(() => stop?.())
  return (
    <span
      hidden
      ref={(element: HTMLElement) => {
        marker = element
      }}
    />
  )
}
