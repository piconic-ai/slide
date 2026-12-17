import { parsePage } from '../share/path'
import { loadReadingFrame } from '../share/reading-frame-client'
import { readingScale } from '../share/reading-geometry'

type Stop = () => void
type MountedFrame = { box: HTMLElement; frame: HTMLIFrameElement }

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

export function mountArticleFrames(article: HTMLElement): Stop {
  const origin = publicDeckOrigin(
    article.closest('main'),
    article.ownerDocument,
  )
  if (!origin) return () => {}
  const frames = new Map<Element, MountedFrame>()
  const resize = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const mounted = frames.get(entry.target)
      if (mounted) scaleFrame(mounted.box, entry.contentRect.width)
    }
  })
  const boxes = article.querySelectorAll<HTMLElement>('div[data-article-frame]')
  for (const box of boxes) {
    if (box.dataset.articleFrame !== origin || box.querySelector('iframe'))
      continue
    const page = parsePage(box.dataset.articleFramePage ?? '')
    const link = box.querySelector<HTMLAnchorElement>(
      ':scope > a[data-article-jump]',
    )
    if (page === null || link?.dataset.articleJump !== String(page)) continue
    scaleFrame(box, box.getBoundingClientRect().width)
    frames.set(box, { box, frame: createArticleFrame(box, origin, page) })
    resize.observe(box)
  }
  return () => {
    resize.disconnect()
    for (const { box, frame } of frames.values()) {
      frame.remove()
      box.style.removeProperty(scaleProperty)
    }
    frames.clear()
  }
}
