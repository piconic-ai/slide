/** @jsxImportSource hono/jsx */
import { PageInput } from '@/components/ui/input/server'
import { PageButton } from '@/components/ui/button/server'
import { routeOf } from '@/zero/shared'
import type { Context } from 'hono'
import { raw } from 'hono/html'
import { langOf } from '../site/lang'
import { servicePage } from '../site/service-page'
import { helpBotTitle } from '../site/help-bot-body'
import { messages, type Lang } from '../site/i18n'
import { SERVICE_PAGE_POLICY } from '../site/shell'
import { aimName, aimSummary, HELP_AIMS, type HelpAim } from './aims'
import {
  articlesOfAim,
  relatedOf,
  type Catalog,
  type CatalogEntry,
} from './catalog'
import { helpNumbers, type HelpNumbers } from './numbers'
import {
  HELP_BOT_PATH,
  HELP_PATH,
  HELP_QUERY_PARAM,
  helpAimPath,
} from './paths'
import { MAX_QUERY_CHARS, plainText, type SearchHit } from './search'
import type { SearchQuery } from './search'

/** The help's lists and articles carry only service markup and the frame. */
export const HELP_PAGE_POLICY = SERVICE_PAGE_POLICY

/**
 * The entrance and the results have the search box, which sends to the help
 * itself; that alone is let through. The pages that have no form keep the
 * plain policy, so a move between them and the terms stays in the frame.
 */
export const HELP_SEARCH_PAGE_POLICY = SERVICE_PAGE_POLICY.replace(
  "form-action 'none'",
  "form-action 'self'",
)

/** How many of an aim's articles the entrance lists under its name. */
export const ENTRANCE_ARTICLES = 3

const text = messages({
  ja: {
    title: 'ヘルプ',
    breadcrumb: 'パンくず',
    searchLabel: 'ヘルプを探す',
    searchButton: '探す',
    contactBefore: '見つからないときは、',
    contactLink: 'お問い合わせ',
    contactAfter: 'へ。',
    related: '関係する記事',
    unresolved: '解決しないときは',
    unresolvedAfter: 'から、お知らせください。',
    count: (word: string, n: number) => `${word}の記事 ${n} 件`,
    none: (word: string) => `${word}に合う記事は見つかりませんでした。`,
    aims: '狙いから探す',
  },
  en: {
    title: 'Help',
    breadcrumb: 'Breadcrumb',
    searchLabel: 'Search the help',
    searchButton: 'Search',
    contactBefore: 'Cannot find it? ',
    contactLink: 'Contact us',
    contactAfter: '.',
    related: 'Related articles',
    unresolved: 'If this did not solve it',
    unresolvedAfter: ' and tell us what happened.',
    count: (word: string, n: number) =>
      `${n} ${n === 1 ? 'article' : 'articles'} for “${word}”`,
    none: (word: string) => `No article matches “${word}”.`,
    aims: 'Browse by aim',
  },
})

export const helpTitle = (lang: Lang) => text[lang].title

const searchForm = (lang: Lang, shown: string) => {
  const t = text[lang]
  return (
    <form class="help-search" method="get" action={HELP_PATH} role="search">
      <label class="visually-hidden" for="help-q">
        {t.searchLabel}
      </label>
      <PageInput
        id="help-q"
        type="search"
        name={HELP_QUERY_PARAM}
        value={shown}
        maxlength={MAX_QUERY_CHARS}
        autocomplete="off"
      />
      <PageButton type="submit">{t.searchButton}</PageButton>
    </form>
  )
}

const contactLine = (lang: Lang) => {
  const t = text[lang]
  return (
    <p class="help-contact">
      {t.contactBefore}
      <a href={routeOf('GET /contact')}>{t.contactLink}</a>
      {t.contactAfter}
    </p>
  )
}

const breadcrumbs = (
  lang: Lang,
  trail: readonly Readonly<{ label: string; href?: string }>[],
) => (
  <nav class="help-crumbs" aria-label={text[lang].breadcrumb}>
    <ol>
      {trail.map((item) =>
        item.href ? (
          <li>
            <a href={item.href}>{item.label}</a>
          </li>
        ) : (
          <li aria-current="page">{item.label}</li>
        ),
      )}
    </ol>
  </nav>
)

const entryLink = (entry: CatalogEntry, lang: Lang) => (
  <a href={entry.path}>{entry.article[lang].title}</a>
)

/** The lead of an article as text, for a list and for a page's description. */
export async function leadText(
  entry: CatalogEntry,
  lang: Lang,
  numbers: HelpNumbers = helpNumbers(),
) {
  return plainText(String(await entry.article[lang].lead(numbers)))
}

/**
 * The entrance: the search box, the aims in order, and for each the first
 * articles of its list.
 */
export function helpEntryPage(c: Context, catalog: Catalog) {
  const lang = langOf(c)
  const t = text[lang]
  return servicePage(
    c,
    t.title,
    <>
      <h1>{t.title}</h1>
      {searchForm(lang, '')}
      <div class="help-aims">
        {HELP_AIMS.map((aim) => (
          <section class="help-aim">
            <h2>
              <a href={helpAimPath(aim)}>{aimName(aim, lang)}</a>
            </h2>
            <p class="help-aim-summary">{aimSummary(aim, lang)}</p>
            <ul class="help-links">
              {articlesOfAim(catalog, aim)
                .slice(0, ENTRANCE_ARTICLES)
                .map((entry) => (
                  <li>{entryLink(entry, lang)}</li>
                ))}
            </ul>
          </section>
        ))}
      </div>
      {contactLine(lang)}
    </>,
    'wide',
  )
}

/** The list of one aim's articles: each title with its first sentence. */
export async function helpAimPage(
  c: Context,
  aim: HelpAim,
  catalog: Catalog,
  numbers: HelpNumbers = helpNumbers(),
) {
  const lang = langOf(c)
  const t = text[lang]
  const name = aimName(aim, lang)
  const entries = articlesOfAim(catalog, aim)
  const leads = await Promise.all(
    entries.map((entry) => leadText(entry, lang, numbers)),
  )
  return servicePage(
    c,
    `${name} - ${t.title}`,
    <>
      {breadcrumbs(lang, [
        { label: t.title, href: HELP_PATH },
        { label: name },
      ])}
      <h1>{name}</h1>
      <ul class="help-entries">
        {entries.map((entry, i) => (
          <li>
            {entryLink(entry, lang)}
            <p>{leads[i]}</p>
          </li>
        ))}{' '}
        {aim === 'safety' ? (
          <li>
            <a href={HELP_BOT_PATH}>{helpBotTitle(lang)}</a>
          </li>
        ) : (
          ''
        )}
      </ul>
      {contactLine(lang)}
    </>,
    'wide',
    { head: <meta name="description" content={aimSummary(aim, lang)} /> },
  )
}

/** One article: the lead, the body, related articles and the way to ask. */
export async function helpArticlePage(
  c: Context,
  entry: CatalogEntry,
  catalog: Catalog,
  numbers: HelpNumbers = helpNumbers(),
  fixedBody?: string,
) {
  const lang = langOf(c)
  const t = text[lang]
  const article = entry.article[lang]
  const [lead, body] = await Promise.all([
    article.lead(numbers),
    fixedBody === undefined ? article.body(numbers) : raw(fixedBody),
  ])
  const description = plainText(String(lead))
  const related = relatedOf(catalog, entry)
  return servicePage(
    c,
    `${article.title} - ${t.title}`,
    <>
      {breadcrumbs(lang, [
        { label: t.title, href: HELP_PATH },
        { label: aimName(entry.aim, lang), href: helpAimPath(entry.aim) },
        { label: article.title },
      ])}
      <h1>{article.title}</h1>
      <div class="help-article">
        <p class="help-lead">{lead}</p>
        {body}
      </div>
      {related.length > 0 ? (
        <section class="help-related">
          <h2>{t.related}</h2>
          <ul class="help-links">
            {related.map((item) => (
              <li>{entryLink(item, lang)}</li>
            ))}
          </ul>
        </section>
      ) : (
        ''
      )}
      <section class="help-unresolved">
        <h2>{t.unresolved}</h2>
        <p>
          <a href={routeOf('GET /contact')}>{t.contactLink}</a>
          {t.unresolvedAfter}
        </p>
      </section>
    </>,
    'wide',
    { head: <meta name="description" content={description} /> },
  )
}

/** A word's own text, as it was written, with the marked stretches. */
const excerptHtml = (hit: SearchHit) => {
  const { cut, segments } = hit.excerpt
  return (
    <>
      {cut.before ? '…' : ''}
      {segments.map((segment) =>
        segment.mark ? <mark>{segment.text}</mark> : segment.text,
      )}
      {cut.after ? '…' : ''}
    </>
  )
}

/**
 * The answer to a search. The word is shown as text; nothing the reader typed
 * is markup. A page of results is not listed by search engines.
 */
export function helpSearchPage(
  c: Context,
  query: Extract<SearchQuery, { kind: 'words' }>,
  hits: readonly SearchHit[],
) {
  const lang = langOf(c)
  const t = text[lang]
  return servicePage(
    c,
    `${query.shown} - ${t.title}`,
    <>
      <h1>{t.title}</h1>
      {searchForm(lang, query.shown)}{' '}
      {hits.length > 0 ? (
        <>
          <h2 class="help-aims-heading">{t.count(query.shown, hits.length)}</h2>
          <ul class="help-entries">
            {hits.map((hit) => (
              <li>
                {entryLink(hit.entry, lang)}
                <span class="help-aim-name">
                  {aimName(hit.entry.aim, lang)}
                </span>
                <p lang={hit.excerpt.lang}>{excerptHtml(hit)}</p>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <p>{t.none(query.shown)}</p>
          <h2 class="help-aims-heading">{t.aims}</h2>
          <ul class="help-links">
            {HELP_AIMS.map((aim) => (
              <li>
                <a href={helpAimPath(aim)}>{aimName(aim, lang)}</a>
              </li>
            ))}
          </ul>
        </>
      )}{' '}
      {contactLine(lang)}
    </>,
    'wide',
    { head: <meta name="robots" content="noindex" /> },
  )
}
