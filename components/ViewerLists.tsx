'use client'

import { createQuery, http, onCleanup } from '@barefootjs/client'

import { viewerListVisibility } from '../src/share/viewer-list-visibility'

import { observeViewerLists } from '../src/share/viewer-lists-client'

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
    dispose = observeViewerLists(anchor, visibility, load)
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
