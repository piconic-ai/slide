'use client'

import { onCleanup } from '@barefootjs/client'
import { trackViewerPage } from '../src/share/viewer-page-location-client'
import { watchViewerDeck } from '../src/share/viewer-deck-frame-client'

/** The neighboring server-rendered frame can load with JavaScript disabled. */
export function ViewerDeckFrame() {
  let dispose: (() => void) | undefined
  onCleanup(() => dispose?.())
  const mount = (anchor: HTMLElement) => {
    const frame = anchor
      .closest('.stage')
      ?.querySelector<HTMLIFrameElement>('iframe#deck[data-share]')
    const viewer = anchor.closest<HTMLElement>('.viewer')
    if (frame && viewer) {
      const stopFrame = watchViewerDeck(frame)
      const stopPage = trackViewerPage(viewer, frame)
      dispose = () => {
        stopPage?.()
        stopFrame()
      }
    }
  }
  return <span hidden aria-hidden="true" ref={mount} />
}
