import { parsePage } from '../share/path'
import { loadReadingFrame } from '../share/reading-frame-client'

type Stop = () => void

function publicOrigin(article: HTMLElement): string | null {
  const deck = article
    .closest('main')
    ?.querySelector<HTMLIFrameElement>(
      'iframe#deck[data-share][src]:not([data-origin])',
    )
  if (!deck || !URL.canParse(deck.src)) return null
  const url = new URL(deck.src)
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  return url.origin === article.ownerDocument.location.origin
    ? null
    : url.origin
}

function createArticleFrame(
  box: HTMLElement,
  origin: string,
  page: number,
): HTMLIFrameElement {
  const frame = box.ownerDocument.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin')
  frame.referrerPolicy = 'no-referrer'
  frame.inert = true
  frame.tabIndex = -1
  frame.title =
    box
      .querySelector(':scope > a[data-article-jump]')
      ?.getAttribute('aria-label') ?? ''
  // Set the address before insertion so Safari records no second navigation.
  loadReadingFrame(frame, `${origin}/#${page}`)
  box.insertBefore(frame, box.firstChild)
  return frame
}

export function mountArticleFrames(article: HTMLElement): Stop {
  const origin = publicOrigin(article)
  const frames: HTMLIFrameElement[] = []
  if (!origin) return () => {}
  const boxes = article.querySelectorAll<HTMLElement>('div[data-article-frame]')
  for (const box of boxes) {
    if (box.dataset.articleFrame !== origin || box.querySelector('iframe'))
      continue
    const page = parsePage(box.dataset.articleFramePage ?? '')
    const link = box.querySelector<HTMLAnchorElement>(
      ':scope > a[data-article-jump]',
    )
    if (page === null || link?.dataset.articleJump !== String(page)) continue
    frames.push(createArticleFrame(box, origin, page))
  }
  return () => {
    for (const frame of frames) frame.remove()
  }
}
