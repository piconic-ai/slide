import type { Lang } from '../site/i18n'
import { readPageLine, type PageLine } from './stream-lines'

export function readModelLine(
  line: string,
  asked: ReadonlyMap<number, number>,
  settled: ReadonlySet<number>,
  target: Lang,
): PageLine {
  // The model sometimes appends a single backslash after the JSON object.
  const json = line.endsWith('}\\') ? line.slice(0, -1) : line
  return readPageLine(json, asked, settled, target)
}
