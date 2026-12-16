'use client'

import { onCleanup, onMount } from '@barefootjs/client'
import { mountArticleFrames } from '../src/articles/article-frames-client'

export function ArticlePageFrames() {
  let marker: HTMLElement
  let stop: (() => void) | undefined
  onMount(() => {
    const article = marker.closest<HTMLElement>('[data-viewer-article]')
    if (article) stop = mountArticleFrames(article)
  })
  onCleanup(() => stop?.())
  return (
    <span
      hidden
      aria-hidden="true"
      ref={(element: HTMLElement) => {
        marker = element
      }}
    />
  )
}
