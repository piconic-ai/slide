'use client'

import { createQuery, http, onCleanup } from '@barefootjs/client'

import { viewerListVisibility } from '../src/share/viewer-list-visibility'

const names = ['cites', 'cited-by', 'same-event', 'same-community'] as const

/** The four lists share a read so a recommendation cannot repeat a citation. */
export function ViewerLists(props: { url: string }) {
  const visibility = viewerListVisibility()
  let dispose: (() => void) | undefined
  const [, load] = createQuery(
    () =>
      http.get<{ html: string }>(props.url, {
        generation: String(visibility.generation()),
      }),
    { initial: { html: '' } },
  )
  onCleanup(() => dispose?.())

  const mount = (anchor: HTMLElement) => {
    const page = anchor.closest('.viewer')
    const layout = anchor.closest<HTMLElement>('.viewer-layout')
    if (!page || !layout) return
    const hasSide = layout.dataset.side === 'true'
    const places = names.map((name) =>
      page.querySelector<HTMLElement>('[data-reader-lists="' + name + '"]'),
    )
    const clear = () => {
      for (const place of places) place?.replaceChildren()
      layout.dataset.side = String(hasSide)
    }
    const read = () =>
      visibility.read(load, (fresh) => {
        if (!anchor.isConnected) return
        const fragment = document.createElement('template')
        fragment.innerHTML = fresh.html
        const lists = names.map((name) =>
          fragment.content.querySelector('[data-reader-lists="' + name + '"]'),
        )
        if (lists.some((list) => !list)) return
        lists.forEach((list, i) => {
          if (list) places[i]?.replaceChildren(...Array.from(list.childNodes))
        })
        layout.dataset.side = String(
          hasSide ||
            places.slice(0, 2).some((place) => place?.firstElementChild),
        )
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
    dispose = () => {
      visibility.leave()
      observer.disconnect()
      window.removeEventListener('pagehide', forget)
      window.removeEventListener('pageshow', restore)
      page.removeEventListener('viewer-lists-changed', invalidate)
    }
  }
  return (
    <span
      aria-hidden="true"
      data-viewer-lists-url={props.url}
      className="viewer-lists-anchor"
      ref={mount}
    />
  )
}
