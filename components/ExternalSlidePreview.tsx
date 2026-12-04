'use client'

import {
  createQuery,
  createSignal,
  http,
  onCleanup,
  onMount,
} from '@barefootjs/client'
import type { Child } from '../types'
import { localSlideUrl } from '../src/communities/local-slide-url'

interface ExternalSlidePreviewProps {
  initialPreview: string
  endpoint: string
  help: string
  children?: Child
}

/** Looks up only public service decks; external URLs are submitted as ordinary fields. */
export function ExternalSlidePreview(props: ExternalSlidePreviewProps) {
  const [local, setLocal] = createSignal(false)
  const [label, setLabel] = createSignal(props.initialPreview)
  let root: HTMLElement
  let input: HTMLInputElement
  let fields: HTMLElement
  let request: AbortController | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let lookupUrl = ''
  // `initial` keeps the query from sending on mount; lookups run only through
  // the action, after the debounce, for a hosted URL.
  const [, loadDeck] = createQuery(
    () => http.get<unknown>(props.endpoint, { url: lookupUrl }),
    { initial: null },
  )

  const cancel = () => {
    clearTimeout(timer)
    request?.abort()
  }
  const lookup = async (url: string, signal: AbortSignal) => {
    try {
      lookupUrl = url
      const deck = await loadDeck()
      // A response for an earlier URL, or after the form is gone, is dropped.
      if (
        !signal.aborted &&
        typeof deck === 'object' &&
        deck !== null &&
        'title' in deck &&
        typeof deck.title === 'string' &&
        'author' in deck &&
        typeof deck.author === 'string'
      ) {
        setLabel(deck.title + ' · @' + deck.author)
      }
    } catch {
      // Saving checks the current URL even when its preview is unavailable.
    }
  }
  const update = (changed: boolean) => {
    cancel()
    if (changed) setLabel('')
    const url = localSlideUrl(input.value, location.origin)
    const isLocal = url !== null
    setLocal(isLocal)
    fields.hidden = isLocal
    for (const field of fields.querySelectorAll('input')) {
      field.disabled = isLocal
      if (field.name === 'title') field.required = !isLocal
    }
    if (!changed || !url || url.username || url.password) return
    request = new AbortController()
    const signal = request.signal
    timer = setTimeout(
      () => void lookup(url.origin + url.pathname, signal),
      250,
    )
  }
  onMount(() => {
    input = root.querySelector('input[name=url]')!
    fields = root.querySelector('[data-external-slide-fields]')!
    update(input.value !== input.defaultValue)
  })
  onCleanup(cancel)
  return (
    <div
      ref={(el: HTMLElement) => {
        root = el
      }}
      onInput={(event: Event) => {
        if (event.target === input) update(true)
      }}
    >
      {props.children}
      <div data-local-slide-help="" hidden={!local()}>
        <p>{props.help}</p>
        <p data-local-slide-preview="" role="status">
          {label()}
        </p>
      </div>
    </div>
  )
}
