'use client'

import { onCleanup, onMount } from '@barefootjs/client'
import type { Lang } from '../src/site/i18n'
import { watchTranslatedImages } from '../src/share/translated-image-client'

/** Has the covers of the page it stands on in the reader's language (F50-AC295). */
export function TranslatedImages(props: { language: Lang }) {
  let marker: HTMLElement
  let stop: (() => void) | undefined
  onMount(() => {
    const page = marker.closest('main')
    if (page) stop = watchTranslatedImages(page, props.language)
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
