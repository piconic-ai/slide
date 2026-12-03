'use client'

import { onCleanup } from '@barefootjs/client'
import { loadPostFrames } from '../src/share/post-frames-client'

export function ViewerPostFrames() {
  let dispose: (() => void) | undefined
  onCleanup(() => dispose?.())
  const mount = (anchor: HTMLElement) => {
    const frames = anchor
      .closest('.viewer-layout')
      ?.querySelectorAll<HTMLIFrameElement>('iframe[data-viewer-post-src]')
    if (frames?.length) dispose = loadPostFrames(Array.from(frames))
  }
  return <span ref={mount} hidden aria-hidden="true" />
}
