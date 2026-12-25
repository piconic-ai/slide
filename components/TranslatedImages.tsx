'use client'

import { onCleanup, onMount } from '@barefootjs/client'
import type { Lang } from '../src/site/i18n'
import { watchTranslatedImages } from '../src/share/translated-image-client'

export function TranslatedImages(props: { enabled: boolean; language: Lang }) {
  let marker: HTMLElement
  let stop: (() => void) | undefined
  onMount(() => {
    const root = marker.parentElement?.querySelector('.home-slides')
    if (root) stop = watchTranslatedImages(root, props.enabled, props.language)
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
