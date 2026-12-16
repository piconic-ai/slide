import type { Lang } from '../site/i18n'
import { translationMessages, type ChatMessage } from './prompt'
import type { StreamPage } from './stream-caps'
import {
  EMPTY_LINES,
  lastLine,
  nextLines,
  readPageLine,
  unsettledPages,
  type LineBuffer,
  type PageLine,
} from './stream-lines'

export type AskedPage =
  | Exclude<PageLine, { kind: 'ignored' }>
  /** No valid line came for this number before the answer ended or broke. */
  | Readonly<{ kind: 'failed'; page: number }>

async function* answerLines(stream: AsyncIterable<string>) {
  let buffer: LineBuffer = EMPTY_LINES
  for await (const piece of stream) {
    const { state, lines } = nextLines(buffer, piece)
    buffer = state
    yield* lines
  }
  // Only a clean end makes an unterminated line complete.
  const tail = lastLine(buffer)
  if (tail !== null) yield tail
}

// The model sometimes appends a single backslash after each JSON object.
function stripTrailingBackslash(line: string) {
  return line.endsWith('}\\') ? line.slice(0, -1) : line
}

export async function* askPages(
  askStream: (messages: readonly ChatMessage[]) => AsyncIterable<string>,
  /** Normalized, numbers unique, at least one. */
  pages: readonly StreamPage[],
  target: Lang,
): AsyncIterable<AskedPage> {
  const asked = new Map(
    pages.map(({ page, sentences }) => [page, sentences.length]),
  )
  const settled = new Set<number>()
  try {
    const stream = askStream(translationMessages(pages, target))
    for await (const line of answerLines(stream)) {
      const result = readPageLine(
        stripTrailingBackslash(line),
        asked,
        settled,
        target,
      )
      if (result.kind === 'ignored') continue
      settled.add(result.page)
      yield result
      if (settled.size === asked.size) return
    }
  } catch {
    // A broken stream leaves only the outstanding pages to fail.
  }
  for (const page of unsettledPages(asked, settled)) {
    yield { kind: 'failed', page }
  }
}
