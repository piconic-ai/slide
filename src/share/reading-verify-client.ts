import { TURN_TYPE } from './page-nav-client'
import { flipsToPage } from './reading-flip'
import { SIGN_REQUEST_TYPE, SIGN_TYPE } from './reading-flip-client'

const PAGE_REQUEST_TYPE = 'slide:page-request'
export const VERIFY_READY_TIMEOUT_MS = 10000
export const VERIFY_REQUEST_TIMEOUT_MS = 5000

export type VerifyPorts = {
  schedule(callback: () => void, delayMs: number): () => void
}

function scheduleTimeout(callback: () => void, delayMs: number) {
  const timer = setTimeout(callback, delayMs)
  return () => clearTimeout(timer)
}

function verifyFrame(
  frame: HTMLIFrameElement,
  pages: HTMLElement,
  origin: string,
  signatures: () => readonly string[],
  nextId: () => number,
  schedule: VerifyPorts['schedule'],
) {
  let requestId: number | null = null
  let turns = 0
  frame.dataset.verifying = ''
  let cancel = schedule(finish, VERIFY_READY_TIMEOUT_MS)

  function finish() {
    cancel()
    delete frame.dataset.verifying
    window.removeEventListener('message', receive)
  }

  function request() {
    cancel()
    requestId = nextId()
    cancel = schedule(finish, VERIFY_REQUEST_TIMEOUT_MS)
    frame.contentWindow?.postMessage(
      { type: SIGN_REQUEST_TYPE, id: requestId },
      origin,
    )
  }

  function verify(signature: string) {
    const wrapper = frame.closest('.reading-page')
    const boxes = pages.querySelectorAll(':scope > .reading-page')
    const page = Array.from(boxes).findIndex((box) => box === wrapper) + 1
    const remaining = flipsToPage(signatures(), page, signature)
    if (!remaining || turns >= page - 1) return finish()
    turns++
    frame.contentWindow?.postMessage({ type: TURN_TYPE, turn: 'next' }, origin)
    request()
  }

  function receive(event: MessageEvent) {
    if (
      !event.source ||
      event.source !== frame.contentWindow ||
      event.origin !== origin ||
      !pages.contains(frame)
    )
      return
    const data = event.data
    if (requestId === null) {
      if (data?.type === 'slide:page') request()
    } else if (
      data?.type === SIGN_TYPE &&
      data.id === requestId &&
      typeof data.signature === 'string'
    ) {
      verify(data.signature)
    }
  }

  window.addEventListener('message', receive)
  frame.contentWindow?.postMessage({ type: PAGE_REQUEST_TYPE }, origin)
  return finish
}

const selector = 'iframe.reading-frame'
function visit(node: Node, handle: (frame: HTMLIFrameElement) => void) {
  if (!(node instanceof Element)) return
  if (node instanceof HTMLIFrameElement && node.matches(selector)) handle(node)
  node.querySelectorAll<HTMLIFrameElement>(selector).forEach(handle)
}

export function verifyReadingFrames(
  pages: HTMLElement,
  origin: string,
  signatures: () => readonly string[],
  ports: Partial<VerifyPorts> = {},
): () => void {
  const frames = new Map<HTMLIFrameElement, () => void>()
  let id = 0
  const nextId = () => ++id

  function start(frame: HTMLIFrameElement) {
    if (frames.has(frame) || !pages.contains(frame)) return
    frames.set(
      frame,
      verifyFrame(
        frame,
        pages,
        origin,
        signatures,
        nextId,
        ports.schedule ?? scheduleTimeout,
      ),
    )
  }

  function forget(frame: HTMLIFrameElement) {
    frames.get(frame)?.()
    frames.delete(frame)
  }

  const observer = new MutationObserver((records) => {
    for (const record of records) {
      record.removedNodes.forEach((node) => visit(node, forget))
      record.addedNodes.forEach((node) => visit(node, start))
    }
  })
  observer.observe(pages, { childList: true, subtree: true })
  pages.querySelectorAll<HTMLIFrameElement>(selector).forEach(start)
  return () => {
    observer.disconnect()
    frames.forEach((stop) => stop())
    frames.clear()
  }
}
