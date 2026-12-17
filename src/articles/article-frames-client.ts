import { parsePage } from '../share/path'
import { loadReadingFrame } from '../share/reading-frame-client'
import { readingScale } from '../share/reading-geometry'
import { watchArticleFrameWindow } from './article-frame-window-client'

type Stop = () => void

export function publicDeckOrigin(
  scope: Element | null,
  owner: Document,
): string | null {
  const deck = scope?.querySelector<HTMLIFrameElement>(
    'iframe#deck[data-share][src]:not([data-origin])',
  )
  if (!deck || !URL.canParse(deck.src)) return null
  const url = new URL(deck.src)
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  return url.origin === owner.location.origin ? null : url.origin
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

const scaleProperty = '--article-frame-scale'

function scaleFrame(box: HTMLElement, width: number) {
  const scale = readingScale(width)
  if (scale !== null) box.style.setProperty(scaleProperty, String(scale))
}

function matchingPage(box: HTMLElement, origin: string) {
  if (box.dataset.articleFrame !== origin || box.querySelector('iframe'))
    return null
  const page = parsePage(box.dataset.articleFramePage ?? '')
  const link = box.querySelector<HTMLAnchorElement>(
    ':scope > a[data-article-jump]',
  )
  return link?.dataset.articleJump === String(page) ? page : null
}

export function mountArticleFrames(article: HTMLElement): Stop {
  const origin = publicDeckOrigin(
    article.closest('main'),
    article.ownerDocument,
  )
  if (!origin) return () => {}
  const boxes: HTMLElement[] = []
  const pages = new Map<Element, { box: HTMLElement; page: number }>()
  const resize = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const target = pages.get(entry.target)
      if (target) scaleFrame(target.box, entry.contentRect.width)
    }
  })
  for (const box of article.querySelectorAll<HTMLElement>(
    'div[data-article-frame]',
  )) {
    const page = matchingPage(box, origin)
    if (page === null) continue
    scaleFrame(box, box.getBoundingClientRect().width)
    boxes.push(box)
    pages.set(box, { box, page })
    resize.observe(box)
  }
  const stop = watchArticleFrameWindow(article, {
    boxes,
    create(slot) {
      const box = boxes[slot]
      const page = matchingPage(box, origin)
      if (
        page === null ||
        page !== pages.get(box)?.page ||
        !article.contains(box) ||
        publicDeckOrigin(article.closest('main'), article.ownerDocument) !==
          origin
      )
        return null
      return createArticleFrame(box, origin, page)
    },
  })
  return () => {
    stop()
    resize.disconnect()
    for (const box of boxes) box.style.removeProperty(scaleProperty)
    pages.clear()
  }
}
