'use client'

import { onCleanup } from '@barefootjs/client'
import { watchViewerDeck } from '../src/share/viewer-deck-frame-client'

/** The neighboring server-rendered frame can load with JavaScript disabled. */
export function ViewerDeckFrame() {
  let dispose: (() => void) | undefined
  onCleanup(() => dispose?.())
  const mount = (anchor: HTMLElement) => {
    const frame = anchor
      .closest('.stage')
      ?.querySelector<HTMLIFrameElement>('iframe#deck[data-share]')
    if (frame) dispose = watchViewerDeck(frame)
  }
  return <span hidden aria-hidden="true" ref={mount} />
}
