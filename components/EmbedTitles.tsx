'use client'

import { onCleanup, onMount } from '@barefootjs/client'
import { watchEmbedTitles } from '../src/articles/embed-titles-client'

/**
 * Has the titles of other slides, under the pages of theirs that an article shows, in the
 * language of the reader (F50-AC320).
 */
export function EmbedTitles(props: {
  target: 'ja' | 'en'
  maxSentences: number
  maxSentenceChars: number
  maxTotalChars: number
}) {
  let marker: HTMLElement
  let stop: (() => void) | undefined
  onMount(() => {
    const page = marker.closest('.viewer')
    if (!page) return
    stop = watchEmbedTitles(page, {
      target: props.target,
      caps: {
        maxSentences: props.maxSentences,
        maxSentenceChars: props.maxSentenceChars,
        maxTotalChars: props.maxTotalChars,
      },
    })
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
