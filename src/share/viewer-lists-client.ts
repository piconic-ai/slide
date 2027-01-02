import { ROWS_CAME, ROWS_LEAVE } from '../site/slide-rows'
import type { viewerListVisibility } from './viewer-list-visibility'
import { TRANSLATED_AROUND_EVENT } from './viewer-translation-events'
import { IN_READERS_LANGUAGE } from './words-switch'

const names = ['cites', 'cited-by', 'same-event', 'same-community'] as const

export function observeViewerLists(
  anchor: HTMLElement,
  visibility: ReturnType<typeof viewerListVisibility>,
  load: () => Promise<{ html: string }>,
) {
  const page = anchor.closest('.viewer')
  if (!page) return
  const places = names.map((name) =>
    page.querySelector<HTMLElement>('[data-reader-lists="' + name + '"]'),
  )
  if (places.some((place) => !place)) return
  const clear = () => {
    document.dispatchEvent(new Event(ROWS_LEAVE))
    for (const place of places) place?.replaceChildren()
  }
  const read = () =>
    visibility.read(load, (fresh) => {
      if (!anchor.isConnected || typeof fresh?.html !== 'string') return
      const fragment = document.createElement('template')
      fragment.innerHTML = fresh.html
      const lists = names.map((name) =>
        fragment.content.querySelector('[data-reader-lists="' + name + '"]'),
      )
      if (lists.some((list) => !list)) return
      document.dispatchEvent(new Event(ROWS_LEAVE))
      lists.forEach((list, i) => {
        if (list) places[i]?.replaceChildren(...Array.from(list.childNodes))
      })
      document.dispatchEvent(new Event(ROWS_CAME))
      if (lists.some((_, i) => places[i]?.querySelector(IN_READERS_LANGUAGE)))
        page.dispatchEvent(new Event(TRANSLATED_AROUND_EVENT))
    })
  const observer = new IntersectionObserver(
    ([entry]) => {
      visibility.approach(Boolean(entry?.isIntersecting))
      void read()
    },
    { rootMargin: '120px' },
  )
  const forget = () => {
    visibility.leave()
    clear()
  }
  const invalidate = () => {
    visibility.invalidate()
    clear()
    void read()
  }
  const restore = (event: PageTransitionEvent) => {
    if (event.persisted) {
      visibility.restore()
      void read()
    }
  }
  window.addEventListener('pagehide', forget)
  window.addEventListener('pageshow', restore)
  observer.observe(anchor)
  page.addEventListener('viewer-lists-changed', invalidate)
  return () => {
    visibility.leave()
    observer.disconnect()
    window.removeEventListener('pagehide', forget)
    window.removeEventListener('pageshow', restore)
    page.removeEventListener('viewer-lists-changed', invalidate)
  }
}
