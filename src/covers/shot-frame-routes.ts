import type { Page } from '@cloudflare/puppeteer'
import type { Lang } from '../site/i18n'
import type { ReceiveCaps } from '../translations/receive-caps'
import { SHOT_DEADLINE_MS, shotOptions, type ShotTarget } from './shot'
import {
  failedShot,
  frameAction,
  frameQuestion,
  frameTotal,
  nextFrameState,
  shotFrame,
  type FrameResult,
  type FrameState,
  type ShotFrame,
} from './shot-frame'

/**
 * A local Worker serves both the viewer and the deck from loopback. Chrome
 * treats the document answered by interception as public and then blocks its
 * frame (ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS), so the permission is
 * granted for a loopback viewer only. A public viewer never gets it.
 */
async function allowLoopbackFrames(page: Page, frame: ShotFrame) {
  const { hostname } = new URL(frame.viewer)
  if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname)) return
  const session = await page.createCDPSession()
  // The name differs by Chrome version, so each one is tried on its own.
  for (const permission of [
    'localNetworkAccess',
    'localNetwork',
    'loopbackNetwork',
  ] as const) {
    await session
      .send('Browser.grantPermissions', {
        origin: frame.viewer,
        permissions: [permission],
      })
      .catch(() => {})
  }
}

async function openFrame(page: Page, frame: ShotFrame) {
  const options = shotOptions(frame.url)
  page.on('dialog', (dialog) => void dialog.dismiss().catch(() => {}))
  await page.setViewport(options.viewport)
  await allowLoopbackFrames(page, frame)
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

// Keep the first listener alive through translation and both screenshots.
export async function askFrame(question: ReturnType<typeof frameQuestion>) {
  const frame = document.querySelector('iframe')!
  const child = frame.contentWindow!
  const { origin, message, pageType, textType, caps } = question
  const id = 'id' in message ? message.id : null

  if (question.phase === 'check') {
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    )
  }

  function numberOf(value: unknown) {
    return typeof value === 'number' ? value : undefined
  }

  // Copy only bounded strings so CDP never serializes extra array properties.
  function boundedTexts(value: unknown) {
    if (!Array.isArray(value)) return null
    if (value.length > caps.maxSentences) return 'too-many'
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
        const changed = type === pageType && event.data.page !== question.page
        if (changed) frame.dataset.changed = 'true'
        if (!changed && type !== question.reply) return
        if (
          type === question.reply &&
          question.phase === 'apply' &&
          event.data.id !== id
        )
          return
        if (question.phase !== 'page')
          window.removeEventListener('message', receive)
        const data = {
          type,
          id: event.data.id === id ? id : null,
          page: numberOf(event.data.page) ?? null,
          total: type === pageType ? numberOf(event.data.total) : undefined,
          texts: type === textType ? boundedTexts(event.data.texts) : null,
        }
        resolve({
          fromFrame,
          origin: event.origin,
          data: frame.dataset.changed && !changed ? null : data,
        })
      }
      if (frame.dataset.changed) throw new Error('page changed')
      if (question.phase === 'page')
        frame.addEventListener('load', () => {
          frame.dataset.changed = 'true'
        })
      window.addEventListener('message', receive)
      child.postMessage(message, origin)
    },
  )
}

export async function readFrame(
  frame: ShotFrame,
  caps: ReceiveCaps,
  language: Lang,
  ask: typeof askFrame,
  expired = () => false,
  progress: { total?: number } = {},
): Promise<FrameResult> {
  const nonce = crypto.randomUUID()
  let state: FrameState = { kind: 'page' }
  try {
    while (state.kind === 'page' || state.kind === 'text') {
      if (expired()) return { ...failedShot, ...progress }
      const reply = await ask(frameQuestion(frame, state, caps))
      progress.total ??= frameTotal(frame, reply)
      const next: FrameState = nextFrameState(
        state,
        frame,
        reply,
        nonce,
        caps,
        language,
      )
      if (next === state) return { ...failedShot, ...progress }
      state = next
    }
    return { ...state, ...progress }
  } catch {
    return { ...failedShot, ...progress }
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
  language: Lang,
  remainingMs = SHOT_DEADLINE_MS,
): Promise<FrameResult> {
  return withShotFrame(
    page,
    viewer,
    deck,
    target,
    remainingMs,
    (frame, expired, progress) =>
      readFrame(
        frame,
        caps,
        language,
        (q) => page.evaluate(askFrame, q),
        expired,
        progress,
      ),
  )
}

export async function withShotFrame<T>(
  page: Page,
  viewer: string,
  deck: string,
  target: ShotTarget,
  remainingMs: number,
  work: (
    frame: ShotFrame,
    expired: () => boolean,
    progress: { total?: number },
  ) => Promise<T>,
): Promise<T | (typeof failedShot & { total?: number })> {
  const progress: { total?: number } = {}
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const frame = shotFrame(viewer, deck, target)
    if (!frame || !(remainingMs > 0)) return { ...failedShot, ...progress }
    const ms = Math.min(remainingMs, SHOT_DEADLINE_MS)
    const end = Date.now() + ms
    let stopped = false
    const expired = () => stopped || Date.now() >= end
    const deadline = new Promise<typeof failedShot>((resolve) => {
      timer = setTimeout(() => {
        stopped = true
        resolve(failedShot)
      }, ms)
    })
    const result = openFrame(page, frame).then(() =>
      work(frame, expired, progress),
    )
    const answer = await Promise.race([result, deadline])
    return expired() ? { ...failedShot, ...progress } : answer
  } catch {
    return { ...failedShot, ...progress }
  } finally {
    clearTimeout(timer)
  }
}
