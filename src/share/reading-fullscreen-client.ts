import { turnFrame } from './page-nav-client'
import { readingDeckUrl } from './reading-geometry'
import { READING_TYPE } from './reading-pages-client'

export function turnReadingDeck(from: HTMLElement, turn: 'previous' | 'next') {
  const frame = from
    .closest('.viewer')
    ?.querySelector<HTMLIFrameElement>('iframe#deck')
  if (frame) turnFrame(frame, turn)
}

export function observeReadingFullscreen(deck: HTMLIFrameElement) {
  const origin = new URL(
    readingDeckUrl({ src: deck.src, origin: deck.dataset.origin }),
  ).origin
  const send = (mode: 'fullscreen' | 'off') =>
    deck.contentWindow?.postMessage({ type: READING_TYPE, mode }, origin)
  const receive = (event: MessageEvent) => {
    if (
      !deck.contentWindow ||
      event.source !== deck.contentWindow ||
      event.origin !== origin
    )
      return
    if (event.data?.type === 'slide:page') send('fullscreen')
  }
  window.addEventListener('message', receive)
  send('fullscreen')
  let active = true
  return () => {
    if (!active) return
    active = false
    window.removeEventListener('message', receive)
    send('off')
  }
}
