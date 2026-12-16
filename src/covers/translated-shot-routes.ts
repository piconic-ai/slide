import type { Page } from '@cloudflare/puppeteer'
import type { TranslationLimitsOn } from '../translations/limits'
import { TRANSLATION_VERSION } from '../translations/prompt'
import type { ReceiveCaps } from '../translations/receive-caps'
import { parseTranslationRequest } from '../translations/request'
import { translationPorts } from '../translations/routes'
import { translatePage } from '../translations/translate-page'
import { retryFlatShot } from './serve-routes'
import { isFlatShot, shotOptions, type ShotTarget } from './shot'
import { frameQuestion, type ShotFrame } from './shot-frame'
import { askFrame, readFrame, withShotFrame } from './shot-frame-routes'
import {
  afterReply,
  shotTranslation,
  type ShotTranslation,
} from './translated-shot'

const unavailable = { kind: 'unavailable' } as const

export async function translateShotTexts(
  env: Env,
  limits: TranslationLimitsOn,
  ownerUserId: string,
  texts: readonly string[],
): Promise<ShotTranslation> {
  const request = parseTranslationRequest({ texts, target: 'en' }, limits.caps)
  if (request.kind !== 'ok') return unavailable
  try {
    const ports = translationPorts(env, limits, ownerUserId)
    return shotTranslation(
      await translatePage(ports, {
        sentences: request.sentences,
        target: request.target,
        version: TRANSLATION_VERSION,
      }),
    )
  } catch {
    return unavailable
  }
}

type ShotWork = {
  caps: ReceiveCaps
  translate: (texts: readonly string[]) => Promise<ShotTranslation>
  waitUntil: (work: Promise<unknown>) => void
}

type Result =
  | { kind: 'shot'; bytes: Uint8Array<ArrayBuffer> }
  | { kind: 'not-needed' }
  | { kind: 'unavailable' }

export async function shootOpenFrame(
  page: Pick<Page, 'evaluate' | 'screenshot'>,
  frame: ShotFrame,
  { caps, translate, waitUntil }: ShotWork,
  expired: () => boolean,
): Promise<Result> {
  const ask: typeof askFrame = (question) => page.evaluate(askFrame, question)
  const source = await readFrame(frame, caps, ask, expired)
  if (expired()) return unavailable
  if (source.kind !== 'texts') return source
  const translation = translate(source.texts)
  waitUntil(translation)
  const result = await translation
  if (expired()) return unavailable
  if (result.kind !== 'translated') return result
  if (result.texts.length !== source.texts.length) return unavailable

  const pending = { origin: frame.origin, page: frame.page, id: source.id }
  const apply = { kind: 'apply', id: source.id, texts: result.texts } as const
  const reply = await ask(frameQuestion(frame, apply, caps))
  const state = afterReply('applying', pending, reply)
  if (state !== 'checking' || expired()) return unavailable
  const options = shotOptions(frame.url).screenshotOptions
  const bytes = await retryFlatShot(async () => {
    if (expired()) throw new Error('shot expired')
    const report = await ask(frameQuestion(frame, { kind: 'check' }, caps))
    if (afterReply(state, pending, report) !== 'ready' || expired())
      throw new Error('shot unavailable')
    return (await page.screenshot(options)) as Uint8Array<ArrayBuffer>
  })
  return isFlatShot(bytes.byteLength) ? unavailable : { kind: 'shot', bytes }
}

export function takeTranslatedShot(
  page: Page,
  input: ShotWork & {
    viewer: string
    deck: string
    target: ShotTarget
    remainingMs: number
  },
): Promise<Result> {
  const { viewer, deck, target, remainingMs } = input
  return withShotFrame(
    page,
    viewer,
    deck,
    target,
    remainingMs,
    (frame, expired) => shootOpenFrame(page, frame, input, expired),
  )
}
