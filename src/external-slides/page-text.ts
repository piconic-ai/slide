import { Parser } from 'htmlparser2'
import { descriptionOf } from '../uploads/description'
import { titleOf } from '../uploads/title'

/** The longest title and description kept, as the editing form allows. */
const TITLE_MAX = 200
const DESCRIPTION_MAX = 300

const clean = (value: string | undefined, max: number) => {
  const text = (value ?? '').replace(/\s+/g, ' ').trim()
  return text ? [...text].slice(0, max).join('').trim() : null
}

/**
 * The title and description an external page gives readers: its first
 * og:title and og:description in the head, else its <title> and
 * <meta name="description">. Null where the page says nothing.
 */
export function pageTextOf(html: string): {
  title: string | null
  description: string | null
} {
  let head = true
  const og: { title?: string; description?: string } = {}
  new Parser({
    onopentag(name, attrs) {
      if (name === 'body') head = false
      if (!head || name !== 'meta') return
      const key = (attrs.property ?? attrs.name)?.toLowerCase()
      if (key === 'og:title')
        og.title ??= clean(attrs.content, TITLE_MAX) ?? undefined
      if (key === 'og:description')
        og.description ??= clean(attrs.content, DESCRIPTION_MAX) ?? undefined
    },
  }).end(html)
  return {
    title: og.title ?? clean(titleOf(html) ?? undefined, TITLE_MAX),
    description:
      og.description ??
      clean(descriptionOf(html) ?? undefined, DESCRIPTION_MAX),
  }
}

/** The meta names a page's description is given under. */
const DESCRIPTION_KEYS = new Set([
  'og:description',
  'description',
  'twitter:description',
])

/** Elements a document head holds; any other one starts the body. */
const HEAD_ELEMENTS = new Set([
  'html',
  'head',
  'title',
  'base',
  'link',
  'meta',
  'style',
  'script',
])

/**
 * Every description the page's head declares, in full and in document
 * order: og:description, description and twitter:description, whether named
 * by `property` or `name`. Reading stops where the body starts, so text
 * others can write into the page body never counts.
 */
export function descriptionMetasOf(html: string): string[] {
  let head = true
  // Inside a noscript or template of the head (a tracking pixel, say),
  // elements neither end the head nor count as its descriptions.
  let nested = 0
  const found: string[] = []
  new Parser({
    onopentag(name, attrs) {
      if (!head) return
      if (nested > 0) {
        if (name === 'noscript' || name === 'template') nested++
        return
      }
      if (name === 'noscript' || name === 'template') {
        nested = 1
        return
      }
      if (!HEAD_ELEMENTS.has(name)) head = false
      if (!head || name !== 'meta' || attrs.content === undefined) return
      const keys = [attrs.property, attrs.name].map((key) => key?.toLowerCase())
      if (keys.some((key) => key !== undefined && DESCRIPTION_KEYS.has(key)))
        found.push(attrs.content)
    },
    onclosetag(name) {
      if (head && nested > 0 && (name === 'noscript' || name === 'template'))
        nested--
    },
  }).end(html)
  return found
}
