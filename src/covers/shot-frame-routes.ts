import type { Page } from '@cloudflare/puppeteer'
import type { ReceiveCaps } from '../translations/receive-caps'
import { SHOT_DEADLINE_MS, shotOptions, type ShotTarget } from './shot'
import {
  frameAction,
  frameQuestion,
  nextFrameState,
  shotFrame,
  type FrameState,
  type ShotFrame,
} from './shot-frame'

async function openFrame(page: Page, frame: ShotFrame) {
  const options = shotOptions(frame.url)
  page.on('dialog', (dialog) => void dialog.dismiss().catch(() => {}))
  await page.setViewport(options.viewport)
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
  const { origin, message, pageType, textType } = question
  return new Promise<{ fromFrame: boolean; origin: string; data: unknown }>(
    (resolve) => {
      function receive(event: MessageEvent) {
        const fromFrame = child !== null && event.source === child
        if (!fromFrame || event.origin !== origin) return
        const type = event.data?.type
        if (type !== pageType && type !== textType) return
        if (type === pageType && event.data.page !== question.page)
          frame.dataset.changed = 'true'
        if (message.id) {
          if (type === pageType && !frame.dataset.changed) return
          window.removeEventListener('message', receive)
        } else if (type !== pageType) return
        resolve({ fromFrame, origin: event.origin, data: event.data })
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
) {
  const nonce = crypto.randomUUID()
  let state: FrameState = { kind: 'page' }
  while (state.kind !== 'done') {
    const reply = await ask(frameQuestion(frame, state))
    const next: FrameState = nextFrameState(state, frame, reply, nonce, caps)
    if (next === state) return null
    state = next
  }
  return state.texts
}

export async function shotSentences(
  page: Page,
  viewer: string,
  deck: string,
  target: ShotTarget,
  caps: ReceiveCaps,
) {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const frame = shotFrame(viewer, deck, target)
    if (!frame) return null
    const expired = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), SHOT_DEADLINE_MS)
    })
    const work = openFrame(page, frame).then(() =>
      readFrame(frame, caps, (question) => page.evaluate(askFrame, question)),
    )
    return await Promise.race([work, expired])
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
