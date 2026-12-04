/** @jsxImportSource hono/jsx */
import type { Context } from 'hono'
import { servicePage } from './service-page'
import { langOf } from './lang'
import { raw } from 'hono/html'
import { legalTextContent, pageTitle } from '../legal/document-pages'
import type { LegalText } from '../legal/document'
import type { HtmlEscapedString } from 'hono/utils/html'
import { LEGAL_TEXTS, type LegalTextKind } from '../legal/documents'
import { messages } from './i18n'
import { SERVICE_PAGE_POLICY } from './shell'

import { CONTACT_ADDRESS } from './legal-paths'

export const LEGAL_PAGE_POLICY = SERVICE_PAGE_POLICY

const text = messages({
  ja: {
    contact: 'お問い合わせ',
    contactLead: 'お問い合わせは、次のメールアドレスへお送りください。',
  },
  en: {
    contact: 'Contact',
    contactLead: 'Please send inquiries to this email address.',
  },
})

export const contactPage = (c: Context) => {
  const t = text[langOf(c)]
  return servicePage(
    c,
    t.contact,
    <>
      <h1>{t.contact}</h1>
      <p>{t.contactLead}</p>
      <p class="address">
        <a href={`mailto:${CONTACT_ADDRESS}`}>{CONTACT_ADDRESS}</a>
      </p>
    </>,
    'reading',
  )
}

export async function legalPage(
  c: Context,
  kind: LegalTextKind,
  assets: Fetcher,
) {
  const lang = langOf(c)
  const url = new URL(c.req.url)
  const body = await assets
    .fetch(new URL('/_legal/' + kind + '-' + lang + '.txt', url))
    .then(async (asset) =>
      asset.status === 200 ? raw(await asset.text()) : undefined,
    )
    .catch(() => undefined)
  return legalTextPage(c, LEGAL_TEXTS[kind], body)
}

export function legalTextPage(
  c: Context,
  text: LegalText,
  body?: HtmlEscapedString,
) {
  return servicePage(
    c,
    pageTitle(text),
    legalTextContent(text, langOf(c), body),
    'reading',
    { titleLang: 'ja' },
  )
}
