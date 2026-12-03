'use client'

import { onCleanup, onMount } from '@barefootjs/client'
import { CLIENT_ASSET_PATH } from '../src/offline/limits'
import type { startViewer } from '../src/offline/viewer-client'

/** Mount only beside the shell supplied for a public version. */
export function ViewerOffline() {
  let marker: HTMLElement
  let live = true
  let stop: (() => void) | undefined
  onMount(() => {
    const stage = marker.closest('.stage')
    if (!stage) return
    import(/* @vite-ignore */ CLIENT_ASSET_PATH)
      .then((offline: { startViewer: typeof startViewer }) => {
        if (live && marker.isConnected) stop = offline.startViewer(stage)
      })
      .catch(() => {})
  })
  onCleanup(() => {
    live = false
    stop?.()
  })
  return (
    <span
      hidden
      data-viewer-offline=""
      ref={(el: HTMLElement) => {
        marker = el
      }}
    ></span>
  )
}
