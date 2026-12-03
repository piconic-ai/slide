'use client'

import { createSignal, onMount, onCleanup } from '@barefootjs/client'
import {
  externalPageUrl,
  type ExternalPageNumber,
} from '../src/communities/external-page-number'

interface ExternalPlayerControlsProps {
  sourceUrl: string
  playerUrl: string | null
  number: ExternalPageNumber | null
  originalUrl: string
  openLabel: string
  fallbackLabel: string
  previousLabel: string
  nextLabel: string
  requestedLabel: string
}

/** The remote frame keeps its own controls. The service can only request a page by URL. */
export function ExternalPlayerControls(props: ExternalPlayerControlsProps) {
  const [ready, setReady] = createSignal(false)
  const [simple, setSimple] = createSignal(!props.playerUrl)
  const [page, setPage] = createSignal(props.number?.page ?? 1)
  let footer: HTMLElement
  let frame: HTMLIFrameElement
  const touch = () => {}
  onMount(() => {
    const sibling = footer.previousElementSibling
    if (!(sibling instanceof HTMLIFrameElement)) return
    frame = sibling
    frame.addEventListener('touchstart', touch, { passive: true })
    setReady(true)
  })
  onCleanup(() => frame?.removeEventListener('touchstart', touch))
  const move = (step: number) => {
    const next = page() + step
    if (!props.number || next < 1 || next > 9999) return
    setPage(next)
    frame.src = externalPageUrl(props.sourceUrl, props.number.kind, next)
  }
  const useSimple = () => {
    frame.src = props.sourceUrl
    setSimple(true)
    frame.focus()
  }
  return (
    <footer
      ref={(el: HTMLElement) => {
        footer = el
      }}
    >
      {props.playerUrl && (
        <button
          type="button"
          id="simple"
          hidden={!ready() || simple()}
          onClick={useSimple}
        >
          {props.fallbackLabel}
        </button>
      )}
      <nav
        id="pages"
        aria-label={props.requestedLabel}
        hidden={!ready() || !simple() || !props.number}
      >
        <button
          type="button"
          id="previous"
          aria-label={props.previousLabel}
          disabled={page() <= 1}
          onClick={() => move(-1)}
        >
          ←
        </button>
        <span>
          {props.requestedLabel}{' '}
          <output aria-label={props.requestedLabel}>{page()}</output>
        </span>
        <button
          type="button"
          id="next"
          aria-label={props.nextLabel}
          disabled={page() >= 9999}
          onClick={() => move(1)}
        >
          →
        </button>
      </nav>
      <a
        id="source"
        href={props.originalUrl}
        target="_blank"
        rel="noopener noreferrer nofollow ugc"
      >
        {props.openLabel}
      </a>
    </footer>
  )
}
