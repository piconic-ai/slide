import ts from 'typescript'

/**
 * Kana, kanji (the rare ones past U+FFFF too), their punctuation and the
 * full-width forms. Latin letters and signs are in the other face.
 */
const JAPANESE =
  /[\u3000-\u9fff\uf900-\ufaff\uff00-\uffef\u{20000}-\u{2ffff}]/gu

/** Texts for machines and mail, and screens only the operator sees. */
const ELSEWHERE =
  /^src\/(?:(?:alerts|backups|cost|mail|metrics|operator|perf|privacy)\/|mcp\/(?!oauth-consent)|translations\/(?:name-)?prompt\.ts$)/

/** Long texts to read. Only their headings are set in the service's faces. */
const READING = /^src\/(?:help|legal)\//

/** Whether a file holds words of the service's own screens. */
export const isScreen = (path) =>
  /\.tsx?$/.test(path) &&
  !/\.(?:test|spec|gen|generated)\.|(?:^|\/)test-/.test(path) &&
  !ELSEWHERE.test(path)

const isText = (node) =>
  ts.isStringLiteralLike(node) ||
  ts.isTemplateHead(node) ||
  ts.isTemplateMiddle(node) ||
  ts.isTemplateTail(node) ||
  ts.isJsxText(node)

/** What a text stands under: the nearest property, variable or element. */
function placeOf(node) {
  for (let up = node.parent; up; up = up.parent) {
    if (ts.isPropertyAssignment(up) || ts.isVariableDeclaration(up))
      return up.name.getText()
    if (ts.isJsxElement(up)) return `<${up.openingElement.tagName.getText()}>`
  }
  return ''
}

/** `loginTitle`, `effectsHeading`, `<h2>`: words shown as a heading. */
const isHeading = (place) => /title|heading|^<h[1-3]>$/i.test(place)

/**
 * The Japanese texts of one source file that may be set in the faces: its
 * headings, and its labels unless the file is there to be read. A text with
 * a full stop is a sentence, which stays in the device's face. Comments are
 * not texts. It goes by names and punctuation, so it is a guess; a character
 * it misses still shows, from one of the small files.
 */
export function japaneseWords(path, source) {
  const kind = path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const file = ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    kind,
  )
  const words = []
  const visit = (node) => {
    if (
      isText(node) &&
      node.text.search(JAPANESE) >= 0 &&
      !node.text.includes('。')
    ) {
      const heading = isHeading(placeOf(node))
      if (heading || !READING.test(path))
        words.push({ text: node.text, heading })
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return words
}

const charactersIn = (words) =>
  [...new Set(words.flatMap(({ text }) => text.match(JAPANESE) ?? []))].sort()

/** The characters of the labels, set at 700, and of the headings, set at 800. */
export const charactersOf = (words) => ({
  labels: charactersIn(words.filter(({ heading }) => !heading)),
  headings: charactersIn(words.filter(({ heading }) => heading)),
})
