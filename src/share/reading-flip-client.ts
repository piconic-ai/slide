import { TURN_TYPE } from './page-nav-client'
import { MAX_PAGE } from './path'
import { flipStep } from './reading-flip'

export const SIGN_REQUEST_TYPE = 'slide:sign-request'
export const SIGN_TYPE = 'slide:sign'
export const FLIP_REQUEST_TIMEOUT_MS = 5000
export const FLIP_READY_TIMEOUT_MS = 10000

export type FlipFrame = Pick<HTMLIFrameElement, 'contentWindow' | 'remove'>
export type FlipReport =
  | { kind: 'pages'; count: number; signatures: readonly string[] }
  | { kind: 'done'; count: number; signatures: readonly string[] }
  | { kind: 'failed' }
export type FlipPorts = {
  open(host: HTMLElement, src: string, like: HTMLIFrameElement): FlipFrame
  schedule(callback: () => void, delayMs: number): () => void
}

export function openFlipFrame(
  host: HTMLElement,
  src: string,
  like: HTMLIFrameElement,
): FlipFrame {
  // Match openProbeFrame's permissions and hidden presentation.
  const frame = document.createElement('iframe')
  for (const name of ['sandbox', 'allow', 'referrerpolicy']) {
    const value = like.getAttribute(name)
    if (value !== null) frame.setAttribute(name, value)
  }
  frame.className = 'reading-probe'
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  frame.inert = true
  frame.title = ''
  if (!like.src && like.dataset.origin) {
    frame.name = 'reading-flip'
    frame.dataset.launchPage = '1'
  } else {
    frame.src = src
  }
  return host.appendChild(frame)
}

function scheduleTimeout(callback: () => void, delayMs: number) {
  const timer = window.setTimeout(callback, delayMs)
  return () => window.clearTimeout(timer)
}

type Phase =
  | { kind: 'ready' }
  | { kind: 'signature'; id: number; accept(signature: string): void }
  | { kind: 'stopped' }

export function startFlipCount(
  host: HTMLElement,
  deck: { url: string; origin: string; like: HTMLIFrameElement },
  report: (report: FlipReport) => void,
  ports: Partial<FlipPorts> = {},
): () => void {
  const frame = (ports.open ?? openFlipFrame)(host, deck.url + '#1', deck.like)
  const schedule = ports.schedule ?? scheduleTimeout
  let phase: Phase = { kind: 'ready' }
  let cancel: (() => void) | undefined
  let nextId = 0
  let known: readonly string[] = []

  function stop() {
    if (phase.kind === 'stopped') return
    phase = { kind: 'stopped' }
    cancel?.()
    window.removeEventListener('message', receive)
    frame.remove()
  }

  function finish(result: Extract<FlipReport, { kind: 'done' | 'failed' }>) {
    if (phase.kind === 'stopped') return
    stop()
    report(result)
  }

  function arm(delay: number) {
    const waiting = phase
    cancel = schedule(() => {
      if (phase === waiting) finish({ kind: 'failed' })
    }, delay)
  }

  function request(accept: (signature: string) => void) {
    const id = nextId++
    phase = { kind: 'signature', id, accept }
    arm(FLIP_REQUEST_TIMEOUT_MS)
    frame.contentWindow?.postMessage(
      { type: SIGN_REQUEST_TYPE, id },
      deck.origin,
    )
  }

  function count(signature: string) {
    const step = flipStep(known, signature, MAX_PAGE)
    if (step.kind === 'end')
      return finish({ kind: 'done', count: known.length, signatures: known })
    if (step.kind === 'overflow') return finish({ kind: 'failed' })
    known = step.signatures
    report({ kind: 'pages', count: known.length, signatures: known })
    if (phase.kind === 'stopped') return
    frame.contentWindow?.postMessage(
      { type: TURN_TYPE, turn: 'next' },
      deck.origin,
    )
    request(count)
  }

  function verifyStable(first: string) {
    request((second) => {
      if (second === first) count(first)
      else finish({ kind: 'failed' })
    })
  }

  function receive(event: MessageEvent) {
    if (
      !event.source ||
      event.source !== frame.contentWindow ||
      event.origin !== deck.origin
    )
      return
    const data = event.data
    if (phase.kind === 'ready' && data?.type === 'slide:page') {
      cancel?.()
      request(verifyStable)
    } else if (
      phase.kind === 'signature' &&
      data?.type === SIGN_TYPE &&
      data.id === phase.id &&
      typeof data.signature === 'string'
    ) {
      cancel?.()
      cancel = undefined
      phase.accept(data.signature)
    }
  }

  window.addEventListener('message', receive)
  arm(FLIP_READY_TIMEOUT_MS)
  return stop
}
