import type { Page } from '@cloudflare/puppeteer'
import type { TranslationLimitsOn } from '../translations/limits'
import { TRANSLATION_VERSION } from '../translations/prompt'
import { withinCaps } from '../translations/receive-caps'
import { translationPorts } from '../translations/routes'
import { normalizeSentences } from '../translations/sentences'
import { translatePage } from '../translations/translate-page'
import { retryFlatShot } from './serve-routes'
import { isFlatShot, shotOptions, type ShotTarget } from './shot'
import {
  failedShot,
  frameQuestion,
  frameTotal,
  type FrameResult,
  type ShotFrame,
} from './shot-frame'
import { askFrame, readFrame, withShotFrame } from './shot-frame-routes'
import {
  afterReply,
  shotTranslation,
  type ShotTranslation,
} from './translated-shot'

export async function translateShotTexts(
  env: Env,
  limits: TranslationLimitsOn,
  ownerUserId: string,
  texts: readonly string[],
): Promise<ShotTranslation> {
  try {
    const sentences = normalizeSentences(texts)
    // NFC can expand the already bounded input.
    if (!sentences || !withinCaps(sentences, limits.caps)) return failedShot
    const ports = translationPorts(env, limits, ownerUserId)
    const result = await translatePage(ports, {
      sentences,
      target: 'en',
      version: TRANSLATION_VERSION,
    })
    return shotTranslation(result, sentences)
  } catch {
    return failedShot
  }
}

type ShotWork = {
  limits: TranslationLimitsOn
  translate: (
    texts: readonly string[],
    limits: TranslationLimitsOn,
  ) => Promise<ShotTranslation>
  waitUntil: (work: Promise<unknown>) => void
}

type Result = { total?: number } & (
  | { kind: 'shot'; bytes: Uint8Array<ArrayBuffer> }
  | Exclude<FrameResult, { kind: 'texts' }>
  | Exclude<ShotTranslation, { kind: 'translated' }>
)

export async function shootOpenFrame(
  page: Pick<Page, 'evaluate' | 'screenshot'>,
  frame: ShotFrame,
  { limits, translate, waitUntil }: ShotWork,
  expired: () => boolean,
  progress: { total?: number } = {},
): Promise<Result> {
  const { caps } = limits
  const source = await readFrame(
    frame,
    caps,
    (question) => page.evaluate(askFrame, question),
    expired,
    progress,
  )
  if (expired()) return { ...failedShot, ...progress }
  if (source.kind !== 'texts') return source

  const ask: typeof askFrame = async (question) => {
    const reply = await page.evaluate(askFrame, question)
    progress.total ??= frameTotal(frame, reply)
    return reply
  }
  const pending = { origin: frame.origin, page: frame.page, id: source.id }

  async function check() {
    if (expired()) throw new Error('shot expired')
    const report = await ask(frameQuestion(frame, { kind: 'check' }, caps))
    if (afterReply('checking', pending, report) !== 'ready' || expired())
      throw new Error('shot unavailable')
  }

  try {
    const translation = translate(source.texts, limits)
    waitUntil(translation)
    const result = await translation
    if (expired()) return { ...failedShot, ...progress }
    if (result.kind !== 'translated') return { ...result, ...progress }
    if (result.texts.length !== source.texts.length)
      return { ...failedShot, ...progress }

    const apply = { kind: 'apply', id: source.id, texts: result.texts } as const
    const reply = await ask(frameQuestion(frame, apply, caps))
    if (afterReply('applying', pending, reply) !== 'checking')
      return { ...failedShot, ...progress }
    const options = shotOptions(frame.url).screenshotOptions
    const bytes = await retryFlatShot(async () => {
      await check()
      const image = await page.screenshot(options)
      await check()
      return image as Uint8Array<ArrayBuffer>
    })
    return isFlatShot(bytes.byteLength)
      ? { ...failedShot, ...progress }
      : { kind: 'shot', bytes, ...progress }
  } catch {
    return { ...failedShot, ...progress }
  }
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
    (frame, expired, progress) =>
      shootOpenFrame(page, frame, input, expired, progress),
  )
}
