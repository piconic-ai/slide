import { Parser } from 'htmlparser2'
import type { Lang } from '../site/i18n'
import type { ReceiveCaps } from '../translations/receive-caps'
import { normalizeSentence } from '../translations/sentences'
import { worthAsking } from '../translations/source-language'
import type { ArticleStatus } from './article'
import { articleTranslationBatches } from './article-translation-batches'

/** Decoded text and its half-open range in the original HTML. */
type Piece = Readonly<{ text: string; start: number; end: number }>
type Source = Readonly<{ text: string; offsets: readonly number[] }>

function excluded(name: string, attrs: Record<string, string>): boolean {
  return (
    name === 'pre' ||
    name === 'code' ||
    name === 'img' ||
    attrs.translate?.toLowerCase() === 'no' ||
    attrs.class?.split(/\s+/).includes('article-embed') ||
    'data-article-jump' in attrs
  )
}

function collectText(
  data: string,
  offsets: readonly number[],
  target: Lang,
  pieces: Source[],
) {
  const add = (part: string, index: number) => {
    const text = part.trim()
    const normalized = normalizeSentence(text)
    if (!worthAsking([normalized], target)) return
    const start = index + part.length - part.trimStart().length
    pieces.push({
      text,
      offsets: offsets.slice(start, start + text.length + 1),
    })
  }
  const urls =
    /(?<![a-z0-9+.-])(?:[a-z][a-z0-9+.-]*:\/\/|mailto:|www\.)[^\s<>"「」『』、。！？]+/giu
  let index = 0
  for (const url of data.matchAll(urls)) {
    add(data.slice(index, url.index), index)
    index = url.index + url[0].length
  }
  add(data.slice(index), index)
}

function articlePieces(html: string, target: Lang): Source[] {
  const pieces: Source[] = []
  let skipped = 0
  let data = ''
  const offsets: number[] = []
  const flush = () => {
    if (!data) return
    collectText(data, offsets, target, pieces)
    data = ''
    offsets.length = 0
  }
  const parser = new Parser({
    onopentag(name, attrs) {
      flush()
      if (skipped || excluded(name, attrs)) skipped++
    },
    onclosetag() {
      flush()
      if (skipped) skipped--
    },
    oncomment: flush,
    onend: flush,
    ontext(value) {
      if (skipped) return
      // The parser reports character references separately within one text node.
      for (let i = 0; i < value.length; i++)
        offsets[data.length + i] = parser.startIndex + i
      data += value
      offsets[data.length] = parser.endIndex + 1
    },
  })
  parser.end(html)
  return pieces
}

/** Only inspect the rendered public body when the viewer permits translation. */
export function articleTranslation(
  article: Readonly<{ status: ArticleStatus; html: string }>,
  target: Lang,
  caps: ReceiveCaps | null,
): readonly Piece[] | null {
  if (!caps || article.status !== 'published') return null
  const sources = articlePieces(article.html, target)
  const batches = articleTranslationBatches(
    sources.map((source) => source.text),
    caps,
  )
  const pieces: Piece[] = []
  for (const batch of batches) {
    const texts = batch.map(({ text }) => normalizeSentence(text))
    if (!worthAsking(texts, target)) continue
    for (const { node, start, end, text } of batch) {
      const { offsets } = sources[node]
      pieces.push({ text, start: offsets[start], end: offsets[end] })
    }
  }
  return pieces.length ? pieces : null
}

/** Insert marks only in the viewer's copy of the rendered article. */
export function markedArticleHtml(
  article: Readonly<{ status: ArticleStatus; html: string }>,
  target: Lang,
  caps: ReceiveCaps | null,
): string | null {
  const pieces = articleTranslation(article, target, caps)
  if (!pieces) return null
  let result = ''
  let from = 0
  for (const { start, end } of pieces) {
    result += article.html.slice(from, start)
    result += '<span data-article-piece="">'
    result += article.html.slice(start, end) + '</span>'
    from = end
  }
  return result + article.html.slice(from)
}
