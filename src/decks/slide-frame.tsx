/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx'
import { PageButton } from '@/components/ui/button/server'
import { StatusChip } from '@/components/StatusChip'
import {
  hiddenRevision,
  panelText,
  publicationAction,
  viewerLink,
  type PanelView,
} from '../publication/panel'
import {
  versionRows,
  type VersionRow,
  type VersionRowKind,
} from '../publication/version-rows'
import { noteDate } from '../share/dates'
import type { Handle } from '../share/handle'
import { ownerViewerPath } from '../share/path'
import { FrameHelpMark } from '@/components/FrameHelpMark'
import { DropZone } from '@/components/DropZone'
import { messages, type Lang } from '../site/i18n'
import type { DeckSlug } from './deck-id'
import { editRow } from './edit-item'

const text = messages({
  ja: {
    publication: '公開',
    version: '新しい版',
    received: {
      visible: (day: Child) => <>{day}の版</>,
      unpublished: (day: Child) => <>{day}の版</>,
      stopped: (day: Child) => <>止める前の版({day})</>,
      newer: (day: Child) => <>{day}の版</>,
    } satisfies Received,
    buttons: {
      visible: '公開を止める',
      unpublished: '公開する',
      stopped: 'もう一度公開する',
      newer: 'この版を公開する',
    } satisfies Record<VersionRowKind, string>,
    view: '見る',
    dropTitle: 'ここにドロップもできます',
    dropNote: '共有 URL は変わりません。記事と関連リンクも残ります。',
    firstDropTitle: 'スライドをドロップ',
    firstDropNote: '置くと、ここから公開できます。',
  },
  en: {
    publication: 'Publishing',
    version: 'New version',
    received: {
      visible: (day: Child) => <>Version of {day}</>,
      unpublished: (day: Child) => <>Version of {day}</>,
      stopped: (day: Child) => <>The version before you stopped ({day})</>,
      newer: (day: Child) => <>Version of {day}</>,
    } satisfies Received,
    buttons: {
      visible: 'Stop publishing',
      unpublished: 'Publish',
      stopped: 'Publish again',
      newer: 'Publish this version',
    } satisfies Record<VersionRowKind, string>,
    view: 'View',
    dropTitle: 'You can also drop a file here',
    dropNote:
      'The share link stays the same. The article and related links stay too.',
    firstDropTitle: 'Drop your slides',
    firstDropNote: 'Then you can publish them here.',
  },
})

/** What a line says of its version, around the day it was received. */
type Received = Record<VersionRowKind, (day: Child) => Child>

/**
 * The form of a row's one button. Stopping is the quiet choice; publishing
 * is primary, except a newer version's while the first row also publishes,
 * so that one primary button shows at a time.
 */
function rowForm(
  deck: string,
  view: PanelView,
  row: VersionRow,
  primary: boolean,
  label: string,
) {
  return (
    <form method="post" action={publicationAction(deck)}>
      {hiddenRevision(view.state)}
      <input type="hidden" name="action" value={row.action} />
      {row.action === 'publish' ? (
        <input
          type="hidden"
          name="deploymentId"
          value={row.version.deploymentId}
        />
      ) : null}
      <PageButton variant={primary ? 'default' : 'outline'}>{label}</PageButton>
    </form>
  )
}

/**
 * What "view" opens: the version in the author's viewer. The one readers see
 * opens as readers see it, at the plain address; any other version names
 * itself in the address. Nothing without a handle or a content origin.
 */
const viewHref = (
  deck: DeckSlug,
  handle: Handle | null,
  view: PanelView,
  row: VersionRow | undefined,
) =>
  row === undefined || handle === null || !view.delivery
    ? null
    : ownerViewerPath(
        handle,
        deck,
        row.kind === 'visible' ? null : row.version.deploymentId,
      )

const rowsOf = (view: PanelView) =>
  view.takedown
    ? []
    : versionRows(view.state.publication, view.pointed, view.latest)

/**
 * Where the preview's "view" leads: the version the publication points at,
 * which the first line is about (F03-AC291).
 */
export const firstVersionHref = (
  deck: DeckSlug,
  handle: Handle | null,
  view: PanelView,
) => viewHref(deck, handle, view, rowsOf(view)[0])

function versionLine(
  deck: DeckSlug,
  view: PanelView,
  row: VersionRow,
  /** One primary button shows at a time. */
  primary: boolean,
  /** The state of publication, on the first line only; where to see it, on the other. */
  extra: Readonly<{ chip?: Child; href?: string | null }>,
  lang: Lang,
) {
  const t = text[lang]
  const at = new Date(row.version.readyAt * 1000)
  return (
    <div class="version-line" data-version-row={row.kind}>
      <p class="edit-row-text">
        {extra.chip}{' '}
        <span class="edit-row-note">
          {t.received[row.kind](
            <time datetime={at.toISOString()}>
              {noteDate(lang, at.getTime(), view.now)}
            </time>,
          )}
        </span>
      </p>
      {extra.href ? viewerLink(extra.href, t.view) : null}
      {rowForm(deck, view, row, primary, t.buttons[row.kind])}
    </div>
  )
}

/**
 * What readers see and what can change it, as the first two lines of a slide's
 * page (F02-AC73):
 *
 * - "公開": the version the publication points at, with the tag that says where
 *   publication stands and the one button that changes it;
 * - "新しい版": a newer version with the button that publishes it, if there is
 *   one, and where the next one is dropped.
 *
 * Each version is published by one button only. An operator's takedown refuses
 * every action, so it leaves only the place to drop a version; and with none
 * received that place is all there is, and large.
 */
export function versionRowsOf(
  deck: DeckSlug,
  handle: Handle | null,
  view: PanelView,
  lang: Lang,
) {
  const t = text[lang]
  const [first, newer] = rowsOf(view)
  const received = view.latest !== null || view.pointed !== null
  const kind = view.state.publication.kind
  return (
    <>
      {first &&
        editRow(
          {
            frame: 'publication',
            name: t.publication,
            help: <FrameHelpMark mark="deck-slide" lang={lang} />,
          },
          versionLine(
            deck,
            view,
            first,
            first.action !== 'pause',
            {
              chip: (
                <StatusChip state={kind}>
                  {panelText[lang].states[kind]}
                </StatusChip>
              ),
            },
            lang,
          ),
        )}
      {editRow(
        { frame: 'version', name: t.version },
        <>
          {newer &&
            versionLine(
              deck,
              view,
              newer,
              first?.action === 'pause',
              { href: viewHref(deck, handle, view, newer) },
              lang,
            )}
          <DropZone
            lang={lang}
            placement={received ? 'replace' : 'first'}
            slug={deck}
            title={received ? t.dropTitle : t.firstDropTitle}
            note={received ? t.dropNote : t.firstDropNote}
          />
        </>,
      )}
    </>
  )
}
