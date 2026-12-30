'use client'

import { Button } from './ui/button'
import { createSignal, onCleanup } from '@barefootjs/client'
import { FULLSCREEN_MARK } from '../src/share/slide-marks'
import { viewerFullscreen } from '../src/share/viewer-fullscreen-client'

/** There from the start, as the slides are, and gone only where they have no frame. */
export function ViewerFullscreen(props: { label: string }) {
  const [frameless, setFrameless] = createSignal(false)
  let controls: ReturnType<typeof viewerFullscreen>
  onCleanup(() => controls?.dispose())
  return (
    <Button
      type="button"
      variant="outline"
      className="viewer-fullscreen-trigger"
      aria-label={props.label}
      data-viewer-fullscreen="deck"
      hidden={frameless()}
      ref={(element: HTMLButtonElement) => {
        controls = viewerFullscreen(element)
        setFrameless(!controls)
      }}
      onClick={() => {
        void controls?.open()
      }}
    >
      <svg className="screen-mark" viewBox="0 0 28 28" aria-hidden="true">
        <path d={FULLSCREEN_MARK} />
      </svg>
    </Button>
  )
}
