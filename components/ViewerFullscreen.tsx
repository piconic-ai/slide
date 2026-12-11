'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { viewerFullscreen } from '../src/share/viewer-fullscreen-client'

/** The entry point only appears once the matching slide frame is available. */
export function ViewerFullscreen(props: { label: string }) {
  const [ready, setReady] = createSignal(false)
  let button: HTMLButtonElement
  let controls: ReturnType<typeof viewerFullscreen>
  onMount(() => {
    controls = viewerFullscreen(button)
    setReady(Boolean(controls))
  })
  onCleanup(() => controls?.dispose())
  return (
    <button
      type="button"
      className="button-secondary viewer-fullscreen-trigger"
      aria-label={props.label}
      data-viewer-fullscreen="deck"
      hidden={!ready()}
      ref={(element: HTMLButtonElement) => {
        button = element
      }}
      onClick={() => {
        void controls?.open()
      }}
    />
  )
}
