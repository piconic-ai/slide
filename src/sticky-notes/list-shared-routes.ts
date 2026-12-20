import type { Context } from 'hono'
import { langOf } from '../site/lang'
import { privatePage } from '../site/private-page-routes'
import { notesLogin } from './list-pages'
import { listText } from './list-text'

export function login(c: Context) {
  const lang = langOf(c)
  return privatePage(c, listText[lang].title, notesLogin(lang), 401, 'narrow')
}
