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
