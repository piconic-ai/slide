'use client'

import { Button } from './ui/button'
import { createSignal, onCleanup } from '@barefootjs/client'
import { viewerFullscreen } from '../src/share/viewer-fullscreen-client'

/** The entry point only appears once the matching slide frame is available. */
export function ViewerFullscreen(props: { label: string }) {
  const [ready, setReady] = createSignal(false)
  let controls: ReturnType<typeof viewerFullscreen>
  onCleanup(() => controls?.dispose())
  return (
    <Button
      type="button"
      variant="outline"
      className="viewer-fullscreen-trigger"
      aria-label={props.label}
      data-viewer-fullscreen="deck"
      hidden={!ready()}
      ref={(element: HTMLButtonElement) => {
        controls = viewerFullscreen(element)
        setReady(Boolean(controls))
      }}
      onClick={() => {
        void controls?.open()
      }}
    />
  )
}
