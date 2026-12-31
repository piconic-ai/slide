import type { Page } from '@cloudflare/puppeteer'
import type { DeckId } from '../decks/deck-id'
import type { Lang } from '../site/i18n'
import type { TranslationLimitsOn } from '../translations/limits'
import { TRANSLATION_VERSION } from '../translations/prompt'
import { withinCaps } from '../translations/receive-caps'
import { translationPorts } from '../translations/shared-routes'
import { normalizeSentences } from '../translations/sentences'
import { translatePage } from '../translations/translate-page'
import { retryFlatShot } from './serve-routes'
import { isFlatShot, shotOptions, type ShotTarget } from './shot'
import {
  failedShot,
  frameQuestion,
  frameTotal,
  type ShotFrame,
} from './shot-frame'
import { askFrame, readFrame, withShotFrame } from './shot-frame-routes'
import {
  afterReply,
  shotTranslation,
  type ShotTranslation,
  type TranslatedShotResult,
} from './translated-shot'

/** Whose page a picture is taken of. */
type ShotSource = Readonly<{
  ownerUserId: string
  deckId: DeckId
  target: ShotTarget
}>

/**
 * The words of the page that a picture is taken of. They are kept as those of this page,
 * and go along with it to whoever opens the slides after they saw the picture (F50-AC301).
 */
export async function translateShotTexts(
  env: Env,
  limits: TranslationLimitsOn,
  { ownerUserId, deckId, target }: ShotSource,
  texts: readonly string[],
  language: Lang,
): Promise<ShotTranslation> {
  try {
    const sentences = normalizeSentences(texts)
    // NFC can expand the already bounded input.
    if (!sentences || !withinCaps(sentences, limits.caps)) return failedShot
    const { find, save, ...ports } = translationPorts(
      env,
      limits,
      ownerUserId,
      deckId,
      target.deploymentId,
    )
    const pages = [target.kind === 'cover' ? 1 : target.page]
    const result = await translatePage(
      {
        ...ports,
        find: (key) => find(key, pages),
        save: (key, translation) => save(key, translation, pages),
      },
      { sentences, target: language, version: TRANSLATION_VERSION },
    )
    return shotTranslation(result, sentences, language)
  } catch {
    return failedShot
  }
}

type ShotWork = {
  language: Lang
  limits: TranslationLimitsOn
  translate: (
    texts: readonly string[],
    limits: TranslationLimitsOn,
  ) => Promise<ShotTranslation>
  waitUntil: (work: Promise<unknown>) => void
}

export async function shootOpenFrame(
  page: Pick<Page, 'evaluate' | 'screenshot'>,
  frame: ShotFrame,
  { limits, language, translate, waitUntil }: ShotWork,
  expired: () => boolean,
  progress: { total?: number } = {},
): Promise<TranslatedShotResult> {
  const { caps } = limits
  const source = await readFrame(
    frame,
    caps,
    language,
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
): Promise<TranslatedShotResult> {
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
