import type { Page } from '@cloudflare/puppeteer'
import type { ReceiveCaps } from '../translations/receive-caps'
import { SHOT_DEADLINE_MS, shotOptions, type ShotTarget } from './shot'
import {
  frameAction,
  frameQuestion,
  nextFrameState,
  shotFrame,
  type FrameResult,
  type FrameState,
  type ShotFrame,
} from './shot-frame'

async function openFrame(page: Page, frame: ShotFrame) {
  const options = shotOptions(frame.url)
  page.on('dialog', (dialog) => void dialog.dismiss().catch(() => {}))
  await page.setViewport(options.viewport)
  await page.setBypassServiceWorker(true)
  await page.setRequestInterception(true)
  let first = true
  page.on('request', (request) => {
    if (request.isInterceptResolutionHandled()) return
    const source = request.frame()
    const action = frameAction(
      frame,
      {
        url: request.url(),
        method: request.method(),
        preflightFor:
          request.headers()['access-control-request-method'] ?? null,
        navigation: request.isNavigationRequest(),
        mainFrame: source === page.mainFrame(),
      },
      first,
      !source || source.parentFrame() === page.mainFrame(),
    )
    if (action === 'respond') {
      first = false
      return request
        .respond({
          contentType: 'text/html',
          headers: { 'content-security-policy': frame.csp },
          body: frame.body,
        })
        .catch(() => {})
    }
    return request[action]().catch(() => {})
  })
  await page.goto(frame.url, options.gotoOptions)
}

// Runs in the top document. Keep listening between the two evaluations so
// a turn after the page report cannot be missed while the worker checks it.
export function askFrame(question: ReturnType<typeof frameQuestion>) {
  const frame = document.querySelector('iframe')!
  const child = frame.contentWindow!
  const { origin, message, pageType, textType, caps } = question

  // Copy only bounded strings so CDP never serializes extra array properties.
  function boundedTexts(value: unknown) {
    if (!Array.isArray(value) || value.length > caps.maxSentences) return null
    const texts: string[] = []
    let total = 0
    for (const text of value) {
      if (typeof text !== 'string') return null
      let length = 0
      for (const _point of text) {
        if (++length > caps.maxSentenceChars || ++total > caps.maxTotalChars)
          return null
      }
      texts.push(text)
    }
    return texts
  }

  return new Promise<{ fromFrame: boolean; origin: string; data: unknown }>(
    (resolve) => {
      function receive(event: MessageEvent) {
        const fromFrame = event.source === child
        if (!fromFrame || event.origin !== origin) return
        const type = event.data?.type
        if (type !== pageType && type !== textType) return
        if (type === pageType && event.data.page !== question.page)
          frame.dataset.changed = 'true'
        if (message.id) {
          if (type === pageType && !frame.dataset.changed) return
          window.removeEventListener('message', receive)
        } else if (type !== pageType) return
        const data = {
          type,
          id: event.data.id === message.id ? (message.id ?? null) : null,
          page: typeof event.data.page === 'number' ? event.data.page : null,
          texts: type === textType ? boundedTexts(event.data.texts) : null,
        }
        resolve({ fromFrame, origin: event.origin, data })
      }
      if (frame.dataset.changed) throw new Error('page changed')
      window.addEventListener('message', receive)
      child.postMessage(message, origin)
    },
  )
}

export async function readFrame(
  frame: ShotFrame,
  caps: ReceiveCaps,
  ask: typeof askFrame,
  expired = () => false,
): Promise<FrameResult> {
  const nonce = crypto.randomUUID()
  let state: FrameState = { kind: 'page' }
  try {
    while (state.kind === 'page' || state.kind === 'text') {
      if (expired()) return { kind: 'unavailable' }
      const reply = await ask(frameQuestion(frame, state, caps))
      const next: FrameState = nextFrameState(state, frame, reply, nonce, caps)
      if (next === state) return { kind: 'unavailable' }
      state = next
    }
    return state
  } catch {
    return { kind: 'unavailable' }
  }
}

// Request interception stays active. The caller applies translations and takes
// the screenshot on this same page, then closes the page and browser on all paths.
export async function shotSentences(
  page: Page,
  viewer: string,
  deck: string,
  target: ShotTarget,
  caps: ReceiveCaps,
  remainingMs = SHOT_DEADLINE_MS,
): Promise<FrameResult> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const frame = shotFrame(viewer, deck, target)
    if (!frame || remainingMs <= 0) return { kind: 'unavailable' }
    let expired = false
    const deadline = new Promise<FrameResult>((resolve) => {
      timer = setTimeout(() => {
        expired = true
        resolve({ kind: 'unavailable' })
      }, remainingMs)
    })
    const work = openFrame(page, frame).then(() =>
      readFrame(
        frame,
        caps,
        (question) => page.evaluate(askFrame, question),
        () => expired,
      ),
    )
    return await Promise.race([work, deadline])
  } catch {
    return { kind: 'unavailable' }
  } finally {
    clearTimeout(timer)
  }
}
