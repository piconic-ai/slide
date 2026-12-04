import { Context } from 'hono'
import type { Lang } from './i18n'

export function pageContext(lang: Lang, path: string) {
  const c = new Context(new Request(new URL(path, 'https://slide.example')))
  c.set('language', lang)
  return c
}
