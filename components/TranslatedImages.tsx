'use client'

import { onCleanup, onMount } from '@barefootjs/client'
import { watchTranslatedImages } from '../src/share/translated-image-client'

export function TranslatedImages(props: { enabled: boolean }) {
  let marker: HTMLElement
  let stop: (() => void) | undefined
  onMount(() => {
    const root = marker.parentElement?.querySelector('.home-tabs')
    if (root) stop = watchTranslatedImages(root, props.enabled)
  })
  onCleanup(() => stop?.())
  return (
    <span
      hidden
      ref={(element: HTMLElement) => {
        marker = element
      }}
    />
  )
}
