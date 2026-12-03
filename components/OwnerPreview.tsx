'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { mountOwnerPreview } from '../src/share/owner-preview-client'

/** The one-time credential stays in the separate server-rendered form. */
export function OwnerPreview(props: { unsupported: string; expired: string }) {
  const [reason, show] = createSignal<'unsupported' | 'expired' | null>(null)
  let notice: HTMLElement
  let dispose: (() => void) | undefined
  onMount(() => {
    dispose = mountOwnerPreview(notice, show)
  })
  onCleanup(() => dispose?.())
  return (
    <div
      className="viewer-notice viewer-notice-quiet"
      data-owner-preview=""
      hidden={reason() === null}
      ref={(root: HTMLElement) => {
        notice = root
      }}
    >
      <p data-reason="unsupported" hidden={reason() !== 'unsupported'}>
        {props.unsupported}
      </p>
      <p data-reason="expired" hidden={reason() !== 'expired'}>
        {props.expired}
      </p>
    </div>
  )
}
