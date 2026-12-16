'use client'

import { onCleanup, onMount } from '@barefootjs/client'
import { watchEnglishImages } from '../src/share/english-image-client'

export function EnglishImages(props: { enabled: boolean }) {
  let marker: HTMLElement
  let stop: (() => void) | undefined
  onMount(() => {
    const root = marker.parentElement?.querySelector('.home-tabs')
    if (root) stop = watchEnglishImages(root, props.enabled)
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
