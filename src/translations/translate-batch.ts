import type { Lang } from '../site/i18n'
import { askPages, type AskedPage } from './ask-pages'
import { pageKeyOf, type PageKey } from './page-key'
import type { ChatMessage } from './prompt'
import { worthAsking } from './source-language'
import type { StoredTranslation } from './store'
import type { StreamPage } from './stream-caps'
import { pageResult, saveAnswer, type TranslationPorts } from './translate-page'
import { outcomeOf, type PageOutcome } from './translate-pages'

/** What translating several pages at once needs from outside. */
export type BatchPorts = Readonly<
  Pick<TranslationPorts, 'reserve'> & {
    /** Both are told the pages of the slides that have these words (F50-AC288). */
    find: (
      key: PageKey,
      pages: readonly number[],
    ) => ReturnType<TranslationPorts['find']>
    save: (
      key: PageKey,
      translation: StoredTranslation,
      pages: readonly number[],
    ) => Promise<void>
    /** The iterator throws when the model cannot be reached. */
    askStream: (messages: readonly ChatMessage[]) => AsyncIterable<string>
  }
>

type Input = Readonly<{
  /** Normalized, numbers unique, in the order the reader wants them. */
  pages: readonly StreamPage[]
  target: Lang
  version: string
  stopped: () => boolean
}>

type Candidate = {
  key: PageKey
  first: StreamPage
  numbers: number[]
}

async function* groupPages({
  pages,
  target,
  version,
  stopped,
}: Input): AsyncGenerator<PageOutcome, Candidate[]> {
  const groups = new Map<string, Candidate>()
  for (const first of pages) {
    if (stopped()) return []
    const { page, sentences } = first
    if (!worthAsking(sentences, target)) {
      yield { page, kind: 'skipped' }
      continue
    }
    const key = await pageKeyOf({ sentences, target, version })
    const group = groups.get(key.pageHash)
    if (group) group.numbers.push(page)
    else groups.set(key.pageHash, { key, first, numbers: [page] })
  }
  return [...groups.values()]
}

function* forAll(
  candidate: Candidate,
  outcome: PageOutcome,
  stopped: Input['stopped'],
): Generator<PageOutcome> {
  for (const page of candidate.numbers) {
    if (stopped()) return
    yield { ...outcome, page }
  }
}

async function findOutcome(
  ports: BatchPorts,
  { first, key, numbers }: Candidate,
): Promise<PageOutcome | null> {
  try {
    const stored = await ports.find(key, numbers)
    return stored && outcomeOf(first, key.targetLang, pageResult(stored))
  } catch {
    return { page: first.page, kind: 'failed', reason: 'failed' }
  }
}

async function* readStored(
  ports: BatchPorts,
  candidates: readonly Candidate[],
  stopped: Input['stopped'],
): AsyncGenerator<PageOutcome, Candidate[]> {
  const missing: Candidate[] = []
  for (const candidate of candidates) {
    if (stopped()) return []
    const outcome = await findOutcome(ports, candidate)
    if (outcome) yield* forAll(candidate, outcome, stopped)
    else missing.push(candidate)
  }
  return missing
}

async function* reserveMissing(
  ports: BatchPorts,
  missing: readonly Candidate[],
  stopped: Input['stopped'],
): AsyncGenerator<PageOutcome, Map<number, Candidate>> {
  const reserved = new Map<number, Candidate>()
  for (const candidate of missing) {
    if (stopped()) break
    const { page, sentences } = candidate.first
    let accepted: boolean
    try {
      accepted = await ports.reserve(sentences)
    } catch {
      yield* forAll(
        candidate,
        { page, kind: 'failed', reason: 'failed' },
        stopped,
      )
      continue
    }
    if (accepted) reserved.set(page, candidate)
    else
      yield* forAll(
        candidate,
        { page, kind: 'failed', reason: 'limit' },
        stopped,
      )
  }
  return reserved
}

async function saveOutcome(
  ports: BatchPorts,
  { key, numbers }: Candidate,
  answer: AskedPage,
): Promise<PageOutcome> {
  const { page } = answer
  const keep = (translation: StoredTranslation) =>
    saveAnswer(
      { save: (...kept) => ports.save(...kept, numbers) },
      key,
      translation,
    )
  switch (answer.kind) {
    case 'translated':
      await keep({ kind: 'translated', texts: answer.texts })
      return answer
    case 'untranslatable':
      await keep({ kind: 'untranslatable' })
      return { page, kind: 'skipped', source: answer.source }
    case 'failed':
      return { page, kind: 'failed', reason: 'failed' }
  }
}

// Ignored lines and partial answers never reach the loop over askPages.
async function* readWhileActive(
  stream: AsyncIterable<string>,
  stopped: Input['stopped'],
) {
  for await (const piece of stream) {
    if (stopped()) return
    yield piece
    if (stopped()) return
  }
}

export async function* translateBatch(
  ports: BatchPorts,
  input: Input,
): AsyncIterable<PageOutcome> {
  const { stopped, target } = input
  const candidates = yield* groupPages(input)
  const missing = yield* readStored(ports, candidates, stopped)
  const reserved = yield* reserveMissing(ports, missing, stopped)
  if (!reserved.size || stopped()) return

  const pages = [...reserved.values()].map(({ first }) => first)
  const ask = (messages: readonly ChatMessage[]) =>
    readWhileActive(ports.askStream(messages), stopped)
  for await (const answer of askPages(ask, pages, target)) {
    if (stopped()) return
    // askPages only yields numbers from this request.
    const candidate = reserved.get(answer.page)!
    const outcome = await saveOutcome(ports, candidate, answer)
    yield* forAll(candidate, outcome, stopped)
    if (stopped()) return
  }
}
