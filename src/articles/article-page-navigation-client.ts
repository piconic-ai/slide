import { parsePage } from '../share/path'

/** Move the viewer above this article, keeping a fallback for the last choice. */
export function listenForArticlePages(
  article: HTMLElement,
  frame: HTMLIFrameElement,
) {
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  let sequence = 0
  let pending:
    | {
        id: number
        timer: ReturnType<typeof setTimeout>
        origin: string
        source: Window
      }
    | undefined

  function clear() {
    clearTimeout(pending?.timer)
    pending = undefined
  }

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
    const source = frame.contentWindow
    if (!source || page === null) return
    event.preventDefault()
    clear()
    const address = frame.src
    const origin = new URL(frame.dataset.origin ?? address).origin
    const id = ++sequence
    source.postMessage({ type: 'slide:open', page, id }, origin)
    const timer = setTimeout(() => {
      pending = undefined
      if (
        !frame.isConnected ||
        frame.src !== address ||
        source !== frame.contentWindow
      )
        return
      const target = origin + '/#' + page
      try {
        source.location.replace(target)
      } catch {
        frame.src = target
      }
    }, 500)
    pending = { id, timer, origin, source }
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    frame.scrollIntoView({
      block: 'start',
      behavior: still ? 'auto' : 'smooth',
    })
  }

  article.addEventListener('click', open, options)
  window.addEventListener(
    'message',
    (event) => {
      if (
        pending &&
        event.source === pending.source &&
        event.origin === pending.origin &&
        event.data?.type === 'slide:opened' &&
        event.data.id === pending.id
      )
        clear()
    },
    options,
  )
  window.addEventListener('pagehide', clear, options)
  return () => {
    clear()
    listeners.abort()
  }
}
