'use client'

import { onCleanup, onMount } from '@barefootjs/client'
import type { Lang } from '../src/site/i18n'
import { watchOwnNames } from '../src/share/own-names-client'
import { watchTranslatedImages } from '../src/share/translated-image-client'

/**
 * Has the covers of the page it stands on in the reader's language (F50-AC295), and its
 * names in their own words when these are wanted (F50-AC303).
 */
export function TranslatedImages(props: { language: Lang }) {
  let marker: HTMLElement
  let stops: (() => void)[] = []
  onMount(() => {
    const page = marker.closest('main')
    if (!page) return
    stops = [watchTranslatedImages(page, props.language), watchOwnNames(page)]
  })
  onCleanup(() => {
    for (const stop of stops) stop()
  })
  return (
    <span
      hidden
      ref={(element: HTMLElement) => {
        marker = element
      }}
    />
  )
}
