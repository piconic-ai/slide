import { z } from 'zod'
import type { Lang } from '../site/i18n'

export type LineBuffer =
  | Readonly<{ kind: 'collecting'; carry: string }>
  | Readonly<{ kind: 'skipping' }>

export const EMPTY_LINES: LineBuffer = { kind: 'collecting', carry: '' }

// With max_tokens at 4,096 for the whole response, a single line rarely
// reaches 32,768 UTF-16 code units. Bound carry if a newline never arrives,
// without setting a length policy for translations.
export const MAX_LINE_CHARS = 32_768

function append(
  state: LineBuffer,
  text: string,
  start: number,
  end: number,
): LineBuffer {
  if (state.kind === 'skipping') return state
  // Reserve one unit for a possible CR until LF arrives, even across fragments.
  if (state.carry.length + (end - start) > MAX_LINE_CHARS + 1)
    return { kind: 'skipping' }
  const carry = state.carry + text.slice(start, end)
  if (carry.length > MAX_LINE_CHARS && !carry.endsWith('\r'))
    return { kind: 'skipping' }
  if (text[end] === '\n' && carry.endsWith('\r'))
    return { kind: 'collecting', carry: carry.slice(0, -1) }
  return { kind: 'collecting', carry }
}

export function nextLines(
  state: LineBuffer,
  text: string,
): Readonly<{ state: LineBuffer; lines: readonly string[] }> {
  const lines: string[] = []
  let start = 0
  let current = state
  while (start < text.length) {
    const end = text.indexOf('\n', start)
    if (end === -1)
      return { state: append(current, text, start, text.length), lines }

    const line = lastLine(append(current, text, start, end))
    if (line !== null) lines.push(line)
    current = EMPTY_LINES
    start = end + 1
  }
  return { state: current, lines }
}

export function lastLine(state: LineBuffer): string | null {
  if (state.kind === 'skipping' || state.carry.length > MAX_LINE_CHARS)
    return null
  return state.carry.trim() === '' ? null : state.carry
}

export type PageLine =
  | Readonly<{
      kind: 'translated'
      page: number
      source: Lang
      texts: readonly string[]
    }>
  | Readonly<{ kind: 'untranslatable'; page: number; source: Lang | 'other' }>
  | Readonly<{
      kind: 'ignored'
      reason:
        | 'not-json'
        | 'wrong-shape'
        | 'unknown-page'
        | 'duplicate'
        | 'wrong-count'
    }>

// Extra keys cannot affect page matching or the translation, so discard them.
const schema = z.object({
  page: z.int(),
  source: z.enum(['ja', 'en', 'other']),
  texts: z.array(z.string()),
})

export function readPageLine(
  line: string,
  /** The numbers handed to the model this time, each with its count of sentences. */
  asked: ReadonlyMap<number, number>,
  /** Numbers already settled by an earlier valid line. */
  settled: ReadonlySet<number>,
  target: Lang,
): PageLine {
  const raw = line.trim()
  if (!raw.startsWith('{')) return { kind: 'ignored', reason: 'not-json' }

  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return { kind: 'ignored', reason: 'not-json' }
  }

  const parsed = schema.safeParse(value)
  if (!parsed.success) return { kind: 'ignored', reason: 'wrong-shape' }

  const { page, source, texts } = parsed.data
  const count = asked.get(page)
  if (count === undefined) return { kind: 'ignored', reason: 'unknown-page' }
  if (settled.has(page)) return { kind: 'ignored', reason: 'duplicate' }

  if (source === 'other' || source === target) {
    if (texts.length !== 0) return { kind: 'ignored', reason: 'wrong-shape' }
    return { kind: 'untranslatable', page, source }
  }
  if (texts.length !== count) return { kind: 'ignored', reason: 'wrong-count' }
  if (texts.some((text) => text.trim() === ''))
    return { kind: 'ignored', reason: 'wrong-shape' }
  return { kind: 'translated', page, source, texts }
}

export function unsettledPages(
  asked: ReadonlyMap<number, number>,
  settled: ReadonlySet<number>,
): readonly number[] {
  return [...asked.keys()].filter((page) => !settled.has(page))
}
