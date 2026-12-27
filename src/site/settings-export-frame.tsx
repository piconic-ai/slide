/** @jsxImportSource hono/jsx */
import { DownloadLinks } from '@/components/DownloadLinks'
import type { DownloadLink } from './download-links'
import { messages, type Lang } from './i18n'
import { panelText } from '../publication/panel'
import type { ExportSlideRow } from '../exports/list-view'
import { exportPageHref } from '../exports/list-view'
import { helpArticlePath } from '../help/paths'

const text = messages({
  ja: {
    note: 'あなたのスライド(限定公開、非公開、運営が非表示にしたものを含みます)と、アカウントの情報を書き出せます。',
    account: 'アカウント',
    slides: 'スライド',
    none: 'まだスライドがありません。',
    hidden: '運営が非表示にしています',
    pages: '書き出しのスライドのページ',
    previous: '前のページ',
    next: '次のページ',
    page: (page: number, last: number) => `${page} / ${last} ページ`,
    agent: 'AI エージェントで書き出す方法',
  },
  en: {
    note: 'Take out all your slides, including unlisted, private and hidden ones, and your account information.',
    account: 'Account',
    slides: 'Slides',
    none: 'You have no slides yet.',
    hidden: 'Hidden by the operator',
    pages: 'Pages of slides to export',
    previous: 'Previous page',
    next: 'Next page',
    page: (page: number, last: number) => `Page ${page} of ${last}`,
    agent: 'Export with an AI agent',
  },
})

/** Where "Export with an AI agent" leads: the article on exporting with an agent. */
export const EXPORT_AGENT_HELP_PATH = helpArticlePath(
  'agent',
  'export-with-agent',
)

/** What the settings page gives the export place. */
export type DataExportView = Readonly<{
  /** The account's information, and the picture when there is one. */
  account: readonly DownloadLink[]
  /** One page of the person's slides. */
  slides: readonly ExportSlideRow[]
  page: number
  lastPage: number
}>

const stateLabel = (row: ExportSlideRow, lang: Lang) =>
  row.hiddenByOperator ? text[lang].hidden : panelText[lang].states[row.state]

const slideRow = (row: ExportSlideRow, lang: Lang) => (
  <li class="export-slide">
    <p class="export-slide-name">{row.name}</p>
    <p class="export-slide-state">{stateLabel(row, lang)}</p>
    {row.links.length > 0 && <DownloadLinks links={row.links} />}
  </li>
)

const pager = (view: DataExportView, lang: Lang) => {
  if (view.lastPage <= 1) return ''
  const t = text[lang]
  return (
    <nav class="export-pages" aria-label={t.pages}>
      {view.page > 1 ? (
        <a href={exportPageHref(view.page - 1)} rel="prev">
          {t.previous}
        </a>
      ) : (
        ''
      )}
      <span aria-current="page">{t.page(view.page, view.lastPage)}</span>
      {view.page < view.lastPage ? (
        <a href={exportPageHref(view.page + 1)} rel="next">
          {t.next}
        </a>
      ) : (
        ''
      )}
    </nav>
  )
}

/**
 * Where a person takes their data out (02-PAGES 09): what it holds, the way to
 * export with an AI agent, the account's links, and one row for each slide (not
 * a table, so it reads the same at 375px).
 */
export const settingsExportFrame = (view: DataExportView, lang: Lang) => {
  const t = text[lang]
  return (
    <section class="panel" id="export">
      <p>{t.note}</p>
      <p>
        <a class="export-help" href={EXPORT_AGENT_HELP_PATH}>
          {t.agent}
        </a>
      </p>
      <h2>{t.account}</h2>
      {view.account.length > 0 && <DownloadLinks links={view.account} />}
      <h2>{t.slides}</h2>
      {view.slides.length === 0 ? (
        <p class="field-note">{t.none}</p>
      ) : (
        <>
          {' '}
          <ul class="export-slides" role="list">
            {view.slides.map((row) => slideRow(row, lang))}
          </ul>
          {pager(view, lang)}
        </>
      )}
    </section>
  )
}
