'use client'

import { onCleanup } from '@barefootjs/client'
import { listenForArticlePages } from '../src/articles/article-page-navigation-client'

/** The article's own page links remain ordinary destinations without scripts. */
export function ArticlePageNavigation() {
  let dispose: (() => void) | undefined
  onCleanup(() => dispose?.())
  function mount(anchor: HTMLElement) {
    const article = anchor.closest<HTMLElement>('[data-viewer-article]')
    const frame = article
      ?.closest('main')
      ?.querySelector<HTMLIFrameElement>('iframe#deck[data-share]')
    if (article && frame) dispose = listenForArticlePages(article, frame)
  }
  return <span hidden aria-hidden="true" ref={mount} />
}
