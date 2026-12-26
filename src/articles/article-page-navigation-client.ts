import { framePageNavigation } from '../share/frame-page-navigation-client'
import { landOnSlides } from './page-landing-client'
import { parsePage } from '../share/path'

/** Move the viewer above this article, keeping a fallback for the last choice. */
export function listenForArticlePages(
  article: HTMLElement,
  frame: HTMLIFrameElement,
) {
  const navigation = framePageNavigation(frame)
  function open(event: MouseEvent) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return
    const link =
      event.target instanceof Element
        ? event.target.closest<HTMLAnchorElement>('a[data-article-jump]')
        : null
    const page = parsePage(link?.dataset.articleJump ?? '')
    if (!link || page === null || !navigation.open(page)) return
    event.preventDefault()
    landOnSlides(link, frame, page)
  }
  article.addEventListener('click', open)
  return () => {
    article.removeEventListener('click', open)
    navigation.dispose()
  }
}
