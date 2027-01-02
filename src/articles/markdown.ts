import MarkdownIt from 'markdown-it'
import type { Token } from 'markdown-it'
import { citationOfHref, type Citation } from '../citations/citation'
import { sanitizedUrlOf } from '../links/sanitize'
import { LINK_CHECK_ATTRIBUTES } from '../share/link-check'
import { sharePath } from '../share/path'
import type { Handle } from '../share/handle'
import type { DeckSlug } from '../decks/deck-id'
import { messages, type Lang } from '../site/i18n'
import { inOwnWords } from '../share/translated-image'

/**
 * The Markdown of an article, turned into HTML the viewer can show. The text
 * is untrusted: it comes from an author, and an AI agent may have written it.
 * So the HTML is never taken from the text. The parser has raw HTML switched
 * off (it is shown as text), and every element and attribute below is written
 * by the renderer rules in this file, not copied from the text. A last check
 * (`onlyAllowed`) refuses any output that holds something else.
 * See docs/dev/f26-article.md.
 */

/** The longest article, in characters (code points). */
export const MAX_ARTICLE_CHARS = 50_000

/** What an article may link to; a link of any other kind is shown as text. */
const LINK_TARGET = /^(?:https?:\/\/|mailto:)/i

/** The rel every link in an article carries. */
const LINK_REL = 'noopener nofollow ugc'

const parser = new MarkdownIt('default', {
  // Raw HTML in the text is shown as text.
  html: false,
  linkify: true,
  typographer: false,
  breaks: false,
})
// Plain links only: `www.example.com` and bare addresses are no links. A
// user name and a password are read as part of an address, so that one
// holding them is refused whole (F26-AC99), not linked up to the @.
parser.linkify.set({
  fuzzyLink: false,
  fuzzyEmail: false,
  fuzzyIP: false,
  urlAuth: true,
})
// Images need uploads, which an article does not have; the text shows as is.
parser.disable('image')

const WEB_LINK = /^https?:/i

/**
 * Whether an address may be a link: `https:`, `http:` or `mailto:`, and for
 * a web address one the URL parser reads with no user name or password. An
 * address like `https://slide.community@evil.example/` leads to the host after
 * the @, so it is shown as text, where it cannot pass for the one before
 * (F26-AC99).
 */
function linkable(url: string): boolean {
  const target = url.trim()
  if (!LINK_TARGET.test(target)) return false
  if (!WEB_LINK.test(target)) return true
  try {
    const parsed = new URL(target)
    return parsed.username === '' && parsed.password === ''
  } catch {
    return false
  }
}
parser.validateLink = linkable

/** Whether an address the URL parser reads holds a user name or password. */
function hasCredentials(address: string): boolean {
  try {
    const url = new URL(address)
    return url.username !== '' || url.password !== ''
  } catch {
    return false
  }
}

/** The text that follows a token, up to the first white space. */
function wordAfter(tokens: readonly Token[], from: number): string {
  let word = ''
  for (const token of tokens.slice(from)) {
    if (token.type !== 'text' && token.type !== 'text_special') break
    const space = token.content.search(/\s/u)
    if (space !== -1) return word + token.content.slice(0, space)
    word += token.content
  }
  return word
}

/**
 * Whether a linked address that ends with its host was cut before a user
 * name: the text after it, up to where a path would start, holds an @ the
 * URL parser reads as the end of a user name.
 */
function cutBeforeUserName(href: string, after: string): boolean {
  if (/^[a-z][a-z\d+.-]*:\/\/[^/?#]*[/?#]/iu.test(href)) return false
  const authority = /^[^/?#\s]*/u.exec(after)?.[0] ?? ''
  const at = authority.lastIndexOf('@')
  return at !== -1 && hasCredentials(`${href}${authority.slice(0, at + 1)}x`)
}

// A bare address is linked up to a character that ends it, such as ( or a
// written-out @ (`&#64;`), though the URL parser reads on into a user name:
// `https://slide.community(x)@evil.example/` leads to evil.example. Such a
// link is put back as its text (F26-AC99).
parser.core.ruler.after('linkify', 'unlink_cut_addresses', (state) => {
  for (const block of state.tokens) {
    const children = block.children
    if (block.type !== 'inline' || !children) continue
    for (let index = children.length - 3; index >= 0; index -= 1) {
      const open = children[index]!
      if (open.type !== 'link_open' || open.markup !== 'linkify') continue
      const href = String(open.attrGet('href') ?? '')
      if (!cutBeforeUserName(href, wordAfter(children, index + 3))) continue
      const text = new state.Token('text', '', 0)
      text.content = children[index + 1]!.content
      children.splice(index, 3, text)
    }
  }
  return true
})

const escape = parser.utils.escapeHtml

/** A share URL of one page of a deck, as an article names it. */
export type PageRef = Readonly<{ handle: string; slug: string; page: number }>

/** The key a page is looked up by. */
export const pageKey = (ref: PageRef) => `${ref.handle}/${ref.slug}/${ref.page}`

/** What an embedded page shows. */
export type Embed =
  /** A page of the article's own slides: pressing it moves the slides above. */
  | Readonly<{ kind: 'own'; imageUrl: string }>
  /** For readers, this page was matched against the current public version. */
  | Readonly<{ kind: 'own-frame'; frameOrigin: string }>
  /** A page of another author's public slides. */
  | Readonly<{
      kind: 'other'
      imageUrl: string
      title: string
      /** The author's display name, or null to show the handle. */
      author: string | null
      /** The slides that have this title of their own, by where they are now. */
      deck?: Readonly<{ deploymentId: string; handle: string; slug: string }>
      /** For a reader of another language (F50-AC320). */
      titleFor?: TitleFor
    }>

/** A title in the language of the reader, or whether their browser may ask for it. */
export type TitleFor =
  | Readonly<{ kind: 'kept'; text: string }>
  | Readonly<{ kind: 'asked'; handle: string; slug: string }>

/** What stands before the title of some slides, and after it. */
type Around = readonly [string, string]

const text = messages({
  ja: {
    own: (page: number) => `${page} ページ · 押すとスライドがこのページに移る`,
    other: (author: string, page: number): Around => [
      `${author}さんの『`,
      `』${page} ページ`,
    ],
    ownLabel: (page: number) => `スライドの ${page} ページへ移る`,
    otherLabel: (author: string, page: number): Around => [
      `${author}さんの『`,
      `』${page} ページを開く`,
    ],
  },
  en: {
    own: (page: number) => `Page ${page} · press to move the slides to it`,
    other: (author: string, page: number): Around => [
      '“',
      `” by ${author}, page ${page}`,
    ],
    ownLabel: (page: number) => `Move the slides to page ${page}`,
    otherLabel: (author: string, page: number): Around => [
      `Open page ${page} of “`,
      `” by ${author}`,
    ],
  },
})

/** The heading of the text is one level down: the viewer's own is an h2. */
const headingTag = (tag: string) => `h${Math.min(Number(tag.slice(1)) + 2, 6)}`

parser.renderer.rules.heading_open = (tokens, index) =>
  `<${headingTag(tokens[index]!.tag)}>`
parser.renderer.rules.heading_close = (tokens, index) =>
  `</${headingTag(tokens[index]!.tag)}>\n`
// Code keeps its text and nothing of the info line (no class from the text).
parser.renderer.rules.fence = (tokens, index) =>
  `<pre><code>${escape(tokens[index]!.content)}</code></pre>\n`
parser.renderer.rules.code_block = parser.renderer.rules.fence
// A table cell's alignment would be a style attribute; cells carry none.
parser.renderer.rules.th_open = () => '<th>'
parser.renderer.rules.td_open = () => '<td>'
/** What the renderer rules read besides the tokens. */
type RenderEnv = Readonly<{ origin: string }>

/** Where a link of the text leads, and whether the reader checks it first. */
type LinkTarget = Readonly<{ href: string; checked: boolean }>

/**
 * Where a link of the text leads. A web address out of the service is
 * sanitized as a related link is (F26-AC100), in the form the URL parser
 * writes, so what is shown is where the browser goes, and the reader checks
 * it before it is followed (F26-AC97). One of the service's own pages (a
 * share URL) stays as written and is followed at once (F26-AC98). A
 * `mailto:` address stays as written and is checked.
 */
function targetOf(written: string, origin: string): LinkTarget {
  if (!WEB_LINK.test(written)) return { href: written, checked: true }
  const url = new URL(written)
  return url.origin === new URL(origin).origin
    ? { href: written, checked: false }
    : { href: sanitizedUrlOf(url.href), checked: true }
}

parser.renderer.rules.link_open = (tokens, index, _options, env) => {
  const written = String(tokens[index]!.attrGet('href') ?? '')
  const { href, checked } = targetOf(written, (env as RenderEnv).origin)
  return `<a href="${escape(href)}" rel="${LINK_REL}"${checked ? ` ${LINK_CHECK_ATTRIBUTES}` : ''}>`
}
parser.renderer.rules.ordered_list_open = (tokens, index) => {
  const start = Number(tokens[index]!.attrGet('start'))
  return Number.isSafeInteger(start) && start > 1 && start < 1_000_000_000
    ? `<ol start="${start}">\n`
    : '<ol>\n'
}

type EmbedMeta = Readonly<{ ref: PageRef; embed: Embed; lang: Lang }>

/** What is written of a page of the article's own slides. */
const ownWords = (page: number, lang: Lang) => ({
  label: escape(text[lang].ownLabel(page)),
  labelMark: ` data-article-jump="${page}"`,
  caption: escape(text[lang].own(page)),
  face: `${page}`,
  faceMark: '',
  mark: '',
})

/**
 * What is written of a page of other slides. Where their title is in the language of the
 * reader, each place has the words that it has itself along; where the browser is to ask
 * for it, the title stands in an element of its own (F50-AC320).
 */
function otherWords(
  ref: PageRef,
  embed: Extract<Embed, { kind: 'other' }>,
  lang: Lang,
) {
  const { title, titleFor } = embed
  const author = embed.author ?? `@${ref.handle}`
  const label = (of: string) => text[lang].otherLabel(author, ref.page).join(of)
  const face = (of: string) => `${of} · ${ref.page}`
  const shown = titleFor?.kind === 'kept' ? titleFor.text : title
  const own = (words: string, attribute = 'data-own-words') =>
    titleFor?.kind === 'kept' ? ` ${attribute}="${escape(words)}"` : ''
  const [before, after] = text[lang].other(author, ref.page)
  const name = titleFor
    ? `<span class="article-embed-title"${own(title)}>${escape(shown)}</span>`
    : escape(title)
  return {
    label: escape(label(shown)),
    labelMark: own(label(title), 'data-own-label'),
    caption: escape(before) + name + escape(after),
    face: escape(face(shown)),
    faceMark: own(face(title)),
    mark:
      titleFor?.kind === 'asked'
        ? ` data-translation-handle="${escape(titleFor.handle)}" data-translation-slug="${escape(titleFor.slug)}"`
        : '',
  }
}

const embedHtml = (ref: PageRef, embed: Embed, lang: Lang) => {
  const words =
    embed.kind === 'other'
      ? otherWords(ref, embed, lang)
      : ownWords(ref.page, lang)
  const href = sharePath(ref.handle as Handle, ref.slug as DeckSlug, ref.page)
  const link = `<a class="article-embed-link" href="${escape(href)}" aria-label="${words.label}"${words.labelMark}>`
  const content =
    embed.kind === 'own-frame'
      ? `<div data-article-frame="${escape(embed.frameOrigin)}" data-article-frame-page="${ref.page}">${link}</a></div>`
      : link +
        `<span class="deck-cover"><span class="deck-cover-name" aria-hidden="true"${words.faceMark}>${words.face}</span>` +
        `<img data-cover src="${escape(embed.imageUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer" /></span></a>`
  return (
    `<div class="article-embed"${words.mark}>${content}` +
    `<p class="article-embed-caption">${words.caption}</p></div>\n`
  )
}

export function hasArticleFrames(html: string): boolean {
  return /<div data-article-frame="https?:\/\/[^"/\s<>]+" data-article-frame-page="[1-9]\d{0,3}">/.test(
    html,
  )
}

/** The titles of the other slides whose pages an article shows, but for those translated. */
export const otherTitles = (html: string): string[] =>
  Array.from(
    html.matchAll(
      /<span class="deck-cover-name" aria-hidden="true">([^<]*) · [1-9]\d{0,3}<\/span><img data-cover /g,
    ),
    ([, title]) => title!,
  )

/** Whether an article came with titles for the browser to ask for (F50-AC320). */
export const asksForTitles = (html: string) =>
  html.includes('<div class="article-embed" data-translation-handle="')

/**
 * Whether an article came with a page of other slides in the reader's language
 * (F50-AC316), or with their title (F50-AC320).
 */
export const hasTranslatedPage = (html: string) =>
  html.includes('<span class="article-embed-title" data-own-words="') ||
  Array.from(html.matchAll(/<img data-cover src="([^"]*)"/g)).some(
    ([, src]) => inOwnWords(src!) !== src,
  )

parser.renderer.rules.article_embed = (tokens, index) => {
  const { ref, embed, lang } = tokens[index]!.meta as EmbedMeta
  return embedHtml(ref, embed, lang)
}

/** The paragraph's text when the whole paragraph is one bare share URL. */
const lone = /^(?:<(\S+)>|(\S+))$/

/**
 * The page a top-level paragraph shows as an image: one line holding nothing
 * but the share URL of one page of a deck, without a query or a fragment,
 * written as a link the text itself makes. A URL inside a sentence, a
 * Markdown link with words of its own, or a URL of another origin is not one.
 */
function embeddedPage(
  tokens: readonly Token[],
  index: number,
  origin: string,
): PageRef | null {
  const open = tokens[index]
  const inline = tokens[index + 1]
  if (
    open?.type !== 'paragraph_open' ||
    open.level !== 0 ||
    inline?.type !== 'inline' ||
    inline.children?.length !== 3 ||
    inline.children[0]?.type !== 'link_open'
  )
    return null
  const written = lone.exec(inline.content.trim())
  const url = written?.[1] ?? written?.[2]
  if (!url || /[?#]/.test(url) || !/^https?:\/\//i.test(url)) return null
  const cited = citationOfHref(url, origin)
  return cited && cited.page > 0 ? cited : null
}

/**
 * A text parsed once. Reading its pages, its links and drawing it all take
 * this, so a view does the parsing a single time.
 */
export type ParsedArticle = readonly Token[]

/** Parses the text; the result is read by the functions below, never changed. */
export const parseArticle = (source: string): ParsedArticle =>
  parser.parse(source, {})

const parsedOf = (text: string | ParsedArticle) =>
  typeof text === 'string' ? parseArticle(text) : text

/**
 * The pages an article is written to show as images, each once, in the order
 * written, however many; which of them are looked up is `pagesWithinLimit`'s.
 */
export function embeddedPages(
  text: string | ParsedArticle,
  origin: string,
): PageRef[] {
  const tokens = parsedOf(text)
  const found = new Map<string, PageRef>()
  for (let index = 0; index < tokens.length; index += 1) {
    const ref = embeddedPage(tokens, index, origin)
    if (ref && !found.has(pageKey(ref))) found.set(pageKey(ref), ref)
  }
  return [...found.values()]
}

/**
 * Every share URL the text links to, a link in a sentence as much as a page
 * shown as an image, each once, in the order written. Links inside code are
 * text and give none.
 */
export function linkedShareUrls(
  text: string | ParsedArticle,
  origin: string,
): Citation[] {
  const found = new Map<string, Citation>()
  const visit = (tokens: readonly Token[]) => {
    for (const token of tokens) {
      if (token.type === 'link_open') {
        const cited = citationOfHref(
          String(token.attrGet('href') ?? ''),
          origin,
        )
        if (cited && !found.has(pageKey(cited)))
          found.set(pageKey(cited), cited)
      }
      if (token.children) visit(token.children)
    }
  }
  visit(parsedOf(text))
  return [...found.values()]
}

/** What the renderer needs besides the text. */
export type ArticleView = Readonly<{
  /** The service's origin, which a share URL starts with. */
  origin: string
  /** The pages to show as images, by `pageKey`; any other page is a link. */
  embeds: ReadonlyMap<string, Embed>
  lang: Lang
}>

/** The elements and attributes an article may hold, and no others. */
const ALLOWED: Readonly<Record<string, readonly string[]>> = {
  p: ['class'],
  h3: [],
  h4: [],
  h5: [],
  h6: [],
  ul: [],
  ol: ['start'],
  li: [],
  blockquote: [],
  pre: [],
  code: [],
  em: [],
  strong: [],
  s: [],
  br: [],
  hr: [],
  table: [],
  thead: [],
  tbody: [],
  tr: [],
  th: [],
  td: [],
  a: [
    'href',
    'rel',
    'class',
    'aria-label',
    'data-article-jump',
    'data-link-check',
    'aria-haspopup',
    'data-own-label',
  ],
  div: [
    'class',
    'data-article-frame',
    'data-article-frame-page',
    'data-translation-handle',
    'data-translation-slug',
  ],
  span: ['class', 'aria-hidden', 'data-own-words'],
  img: ['data-cover', 'src', 'alt', 'loading', 'referrerpolicy'],
}

const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[^<>]*?)?)\s*\/?>/g
const ATTRIBUTE =
  /([a-zA-Z][a-zA-Z0-9_:-]*)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?/g

/**
 * Whether HTML holds only the elements and attributes an article may. The
 * renderer writes nothing else, so this is a second lock on the door, not the
 * first: any `<` that is not a tag of the list, an unquoted or odd attribute,
 * an event handler, a `style`, fails it.
 */
export function onlyAllowed(output: string): boolean {
  const withoutTags = output.replace(TAG, (_all, closing, name, rest) => {
    const attributes = ALLOWED[String(name).toLowerCase()]
    if (!attributes) return '\u0000'
    if (closing && String(rest).trim() !== '') return '\u0000'
    const leftover = String(rest).replace(ATTRIBUTE, (_one, attribute) =>
      attributes.includes(String(attribute).toLowerCase()) ? '' : '\u0000',
    )
    return leftover.trim() === '' ? '' : '\u0000'
  })
  return !withoutTags.includes('<') && !withoutTags.includes('\u0000')
}

/** The text the tokens were made from, for showing it as it was written. */
const sourceOf = (tokens: readonly Token[]) =>
  tokens
    .filter((token) => token.type === 'inline')
    .map((token) => token.content)
    .join('\n\n')

/** The text shown as itself, when nothing else can be trusted. */
const asPlainText = (source: string) =>
  `<p>${escape(source).replaceAll('\n', '<br>\n')}</p>`

/**
 * The HTML of an article. A page in `embeds` replaces the paragraph that
 * holds only its share URL; every other URL stays a link. The result holds
 * only the elements and attributes of `ALLOWED`; if it ever did not, the text
 * is shown as plain text instead.
 */
export function renderArticle(
  text: string | ParsedArticle,
  view: ArticleView,
): string {
  const tokens = parsedOf(text)
  const shown: Token[] = []
  for (let index = 0; index < tokens.length; index += 1) {
    const ref = embeddedPage(tokens, index, view.origin)
    const embed = ref && view.embeds.get(pageKey(ref))
    if (ref && embed) {
      // A copy, so that the parsed text is left as it was.
      const token = Object.assign(
        Object.create(Object.getPrototypeOf(tokens[index])),
        tokens[index],
      ) as Token
      token.type = 'article_embed'
      token.meta = { ref, embed, lang: view.lang } satisfies EmbedMeta
      shown.push(token)
      // The paragraph's three tokens give one.
      index += 2
    } else shown.push(tokens[index]!)
  }
  const output = parser.renderer.render(shown, parser.options, {
    origin: view.origin,
  } satisfies RenderEnv)
  return onlyAllowed(output)
    ? output
    : asPlainText(typeof text === 'string' ? text : sourceOf(tokens))
}
