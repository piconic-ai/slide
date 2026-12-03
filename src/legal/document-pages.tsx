/** @jsxImportSource hono/jsx */
import { html } from 'hono/html'
import type { HtmlEscapedString } from 'hono/utils/html'
import { messages, type Lang } from '../site/i18n'
import { pageShell } from '../site/shell'
import {
  articleHeading,
  articleId,
  isDraft,
  splitLinks,
  SUPPLEMENT_HEADING,
  SUPPLEMENT_ID,
  type Article,
  type LegalText,
  type TextLink,
} from './document'
import { LEGAL_TEXT_PATHS } from './documents'

type Html = HtmlEscapedString | Promise<HtmlEscapedString>

/** The marks of a draft. The text is Japanese only (D-25), so these are too. */
export const DRAFT_SUFFIX = '(下書き)'
export const DRAFT_NOTICE =
  'この文面は下書きです。正式な内容は、施行日を入れて公開します。'

/** Shown above a text when the screen is in English (D-25). */
export const JAPANESE_ONLY_NOTICE = 'This page is available in Japanese only.'

/** Words of the frame around a text; the text itself is never translated. */
const frame = messages({
  ja: { backToPrivacy: 'プライバシーポリシーへ戻る' },
  en: { backToPrivacy: 'Back to the Privacy Policy' },
})

/** The title of a text, with the mark of a draft while it is one. */
export const pageTitle = (text: LegalText): string =>
  isDraft(text) ? `${text.title}${DRAFT_SUFFIX}` : text.title

const style = html`<style>
  /* The text is set in numbered lists as written: the browser numbers them. */
  .legal > p,
  .legal .legal-article > p {
    max-width: 40em;
  }
  .legal ol,
  .legal ul {
    max-width: 40em;
    padding-inline-start: 1.75em;
  }
  .legal-note {
    box-sizing: border-box;
    max-width: 40em;
    margin: 0 0 16px;
    padding: 12px 16px;
    border: 1px solid var(--input);
    border-radius: var(--radius);
  }
  /* The name of a policy stays on one line when the table is a table. */
  @media (min-width: 600px) {
    .legal .legal-table td:last-child {
      white-space: nowrap;
    }
  }
  .legal .legal-table a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
  }
</style>`

const sentence = (text: string, links: readonly TextLink[]) =>
  splitLinks(text, links).map((part) =>
    part.kind === 'link' ? <a href={part.href}>{part.text}</a> : part.text,
  )

const itemList = (items: readonly string[], links: readonly TextLink[]) =>
  items.length ? (
    <ol>
      {items.map((item) => (
        <li>{sentence(item, links)}</li>
      ))}
    </ol>
  ) : null

const article = (value: Article, links: readonly TextLink[]) => (
  <section class="legal-article" aria-labelledby={articleId(value)}>
    <h2 id={articleId(value)}>{articleHeading(value)}</h2>
    {value.body.kind === 'clauses' ? (
      <ol>
        {value.body.clauses.map((clause) => (
          <li>
            {sentence(clause.text, links)}
            {itemList(clause.items, links)}
          </li>
        ))}
      </ol>
    ) : (
      <>
        {value.body.paragraphs.map((p) => (
          <p>{sentence(p, links)}</p>
        ))}
        {itemList(value.body.items, links)}
      </>
    )}
  </section>
)

export function legalBody(text: LegalText, lang: Lang) {
  return (
    <>
      {text.form === 'articles' ? (
        <>
          {text.preamble.map((p) => (
            <p>{sentence(p, text.links)}</p>
          ))}
          {text.articles.map((item) => article(item, text.links))}
        </>
      ) : (
        <>
          <p>{text.description}</p>
          <table class="data-table legal-table">
            <thead>
              <tr>
                {text.columns.map((column) => (
                  <th scope="col">{column}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {text.rows.map((row) => (
                <tr>
                  {[
                    row.destination,
                    row.information,
                    row.purpose,
                    <a href={row.policy.url} rel="noopener noreferrer">
                      {row.policy.label}
                    </a>,
                  ].map((cell, index) => (
                    <td>
                      <span class="cell-label">{text.columns[index]}</span>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p lang={lang}>
            <a class="back-link" href={LEGAL_TEXT_PATHS.privacy}>
              {frame[lang].backToPrivacy}
            </a>
          </p>
        </>
      )}
      <section class="legal-article" aria-labelledby={SUPPLEMENT_ID}>
        <h2 id={SUPPLEMENT_ID}>{SUPPLEMENT_HEADING}</h2>
        <ul>
          {text.history.map((entry) => (
            <li>
              {entry.date}: {entry.summary}
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}

/**
 * One legal text as a page. Everything depends on the text itself: while
 * its first date is not a date, the page says so and is not listed (the
 * route and `indexableLegalPaths` read the same `isDraft`).
 */
export const legalTextPage = (
  text: LegalText,
  lang: Lang,
  url: URL,
  fixedBody: Html = html`${legalBody(text, lang)}`,
) => {
  const draft = isDraft(text)
  const title = pageTitle(text)
  return pageShell({
    lang,
    title,
    titleLang: 'ja',
    url,
    width: 'reading',
    style,
    body: html`<div class="legal" lang="ja">
      <h1>${title}</h1>
      ${
        draft ? html`<p class="legal-note" role="note">${DRAFT_NOTICE}</p>` : ''
      }
      ${
        lang === 'en'
          ? html`<p class="legal-note" role="note" lang="en">
              ${JAPANESE_ONLY_NOTICE}
            </p>`
          : ''
      }
      ${fixedBody}
    </div>`,
  })
}
