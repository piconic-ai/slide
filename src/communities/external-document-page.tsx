/** @jsxImportSource hono/jsx */
import { routeOf } from '@/zero/shared'
import { NoteUndoToast } from '@/components/NoteUndoToast'
import { StickyMark } from '@/components/StickyMark'
import { PageTooltip } from '@/components/ui/tooltip/server'
import { ViewerNotes } from '@/components/ViewerNotes'
import { ViewerStickyNote } from '@/components/ViewerStickyNote'
import type { ViewerNote } from '../sticky-notes/viewer-list'
import { stickyLoginHref } from '../sticky-notes/viewer-note'
import { stickyText } from '../sticky-notes/viewer-text'
import { loginPrompt } from '../site/login-prompt'
import { externalNoteKey } from '../sticky-notes/external-key'
import { DeckCover } from '@/components/DeckCover'
import type { EventCommunityView } from './community'
import { linkRowOf, type LinkRow } from '../share/link-row'
import { viewerLinksFrame } from '../share/viewer-links-frame'
import type { ViewerLink } from '../share/viewer-parts-store'
import {
  eventAndLinks,
  type ShownEvent,
  type ViewerEvent,
} from '../share/viewer-event'
import { eventRefOf } from '../events/event-url'
import { siteNameOf as serviceNameOf } from '../links/link-heading'
import { siteNameOf, type LinkKind } from '../links/link'
import { ViewerShareMenu } from '@/components/ViewerShareMenu'
import { MoreMenu } from '@/components/MoreMenu'
import { NotesAway } from '@/components/NotesAway'
import { NotesTabs } from '@/components/NotesTabs'
import { SLIDE_TITLE } from '../share/opened-slide-page'
import { slidePageFrame } from '../share/slide-page-frame'
import { viewerEditLink } from '../share/viewer-actions'
import {
  viewerAuthor,
  viewerEvent,
  viewerPresenter,
  type ViewerAuthorView,
} from '../share/viewer-author'
import type { Child } from 'hono/jsx'
import type { Lang } from '../site/i18n'
import { type KeptWords, shownWords } from '../translations/shown-words'
import { linkCheckPrompt } from '../share/link-check-prompt'
import { xPostId } from '../share/x-post'
import { ViewerPostFrames } from '@/components/ViewerPostFrames'

/** The notes on some slides, and the login of whose they are; both null for a guest. */
export type DocumentNotes = Readonly<{
  slide: string
  reader: string | null
  notes: readonly ViewerNote[] | null
}>

type DocumentView = {
  sticky?: DocumentNotes
  description?: string | null
  title: string
  /** Who made the slides: an account here, or the name they are listed with. */
  author: ViewerAuthorView | Readonly<{ presenter: string }>
  source: string
  player: { kind: 'native' | 'external'; url: string } | null
  editPath?: string
  disputePath?: string
  shareUrl?: string
  refused?: boolean
  links?: readonly ViewerLink[]
  /** The events among them, in their order. */
  events?: readonly ViewerEvent[]
  meetings: readonly {
    kind: LinkKind
    href: string
    /** The address it stands for. */
    address: string
    /** The heading of its page and the community that has it, where they were read. */
    heading?: string
    community?: EventCommunityView
  }[]
  cover?: boolean
  /** What is kept of the names of gatherings on the page in its reader's language. */
  words?: KeptWords
  previewBand?: Child
  article?: Child
  related: Child
  posts: readonly string[]
}

/** The way to where the slides are, in place of slides that cannot be shown here. */
const outbound = (href: string, label: string) => (
  <a
    class="source-open"
    href={href}
    target="_blank"
    rel="noopener noreferrer nofollow ugc"
    data-link-check=""
    aria-haspopup="dialog"
  >
    {label} ↗
  </a>
)

const fallbackText = {
  ja: {
    refused: 'この資料は埋め込めません。',
    original: 'この資料は配信元でご覧ください。',
  },
  en: {
    refused: 'This document cannot be embedded.',
    original: 'View these slides on the original site.',
  },
}

/** Slides that only a community has listed have no menu, and their notes stay (F47-AC65). */
const canPutAway = ({ author }: DocumentView) => 'handle' in author

const editLink = (view: DocumentView, lang: Lang) =>
  viewerEditLink(view.editPath ?? null, lang)

function moreMenu(view: DocumentView, lang: Lang) {
  const { disputePath: path } = view
  const notes = canPutAway(view) ? view.sticky?.notes : null
  const edit = editLink(view, lang)
  if (!edit && !path && !notes) return null
  return (
    <MoreMenu lang={lang}>
      {edit}
      {notes && (
        <NotesAway
          __instanceId="NotesAway_external"
          lang={lang}
          hasNotes={notes.length > 0}
        />
      )}
      {path && (
        <a href={path}>
          {lang === 'ja'
            ? 'この資料の作者として異議を申し立てる'
            : 'Dispute authorship of this document'}
        </a>
      )}
    </MoreMenu>
  )
}

/** The document itself: its cover, its player, or the way to its source. */
const originalLabel = (lang: Lang) =>
  lang === 'ja' ? '配信元で開く' : 'Open original'

function documentStage(view: DocumentView, lang: Lang) {
  const original = originalLabel(lang)
  if (view.cover) return <DeckCover name={view.title} coverUrl={null} />
  if (!view.player)
    return (
      <div class="source-fallback">
        <p>{fallbackText[lang][view.refused ? 'refused' : 'original']}</p>
        {outbound(view.source, original)}
      </div>
    )
  return (
    <iframe
      src={view.player.url}
      title={view.title}
      sandbox={
        view.player.kind === 'external'
          ? 'allow-scripts allow-same-origin allow-presentation'
          : undefined
      }
      allow="fullscreen"
      referrerpolicy="no-referrer"
    />
  )
}

/** The name a note of these slides is kept with. */
const presenterOf = ({ author }: DocumentView) =>
  'presenter' in author ? author.presenter : '@' + author.handle

/** Where the notes of these slides are, for the parts of the page that show them. */
const notesOf = (view: DocumentView) => ({
  endpoint: routeOf('GET /api/sticky-notes/external'),
  externalKey: externalNoteKey(view.source, view.title, presenterOf(view)).url,
})

function stickyControls(
  view: DocumentView,
  { slide, reader }: NonNullable<DocumentView['sticky']>,
  lang: Lang,
) {
  if (reader === null)
    return (
      <>
        <a
          class="button-secondary sticky-trigger"
          aria-haspopup="dialog"
          data-login-prompt="sticky"
          href={stickyLoginHref(slide)}
        >
          <StickyMark />
          <span class="visually-hidden">{stickyText[lang].label}</span>
          <PageTooltip words={stickyText[lang].toStick} />
        </a>
        {loginPrompt('sticky', slide, lang)}
      </>
    )
  return (
    <ViewerStickyNote
      __instanceId="ViewerStickyNote_external"
      lang={lang}
      slide={slide}
      reader={reader}
      {...notesOf(view)}
    />
  )
}

/** What is done with the document. One that readers cannot open has none of it. */
function documentActions(view: DocumentView, lang: Lang) {
  // Slides readers cannot open have nothing to share (F02-AC21).
  if (!view.shareUrl && !view.disputePath) return null
  return (
    <div
      class="viewer-actions"
      role="group"
      aria-label={lang === 'ja' ? '操作' : 'Actions'}
    >
      {view.shareUrl && (
        <ViewerShareMenu
          __instanceId="ViewerShareMenu_external"
          title={view.title}
          url={view.shareUrl}
          embedCode={null}
          lang={lang}
        />
      )}
      {moreMenu(view, lang)}
    </div>
  )
}

/** A meeting by the heading of its page, or by the service that holds it. */
function meetingEvent(
  { href, address, heading }: DocumentView['meetings'][number],
  words: KeptWords | undefined,
): ShownEvent {
  const event = eventRefOf(address)
  const name = heading ?? (event ? serviceNameOf(event) : address)
  const { text, original } = shownWords(name, words)
  return { name: text, original, href, to: 'page' }
}

/** Where the slides were presented, and the links that stand under them. */
function placeAndLinks(
  view: DocumentView,
  lang: Lang,
): Readonly<{ event: ShownEvent | null; links: readonly LinkRow[] }> {
  const site = (href: string, title: string, post: string | null = null) =>
    ({
      kind: 'other',
      to: 'site',
      href,
      title,
      under: siteNameOf(href),
      post,
    }) as const
  const { words } = view
  const own = eventAndLinks(view.links ?? [], view.events ?? [], words)
  const [first] = view.meetings
  // The first meeting that lists them is where they were presented (F45-AC64).
  const meeting = first?.kind === 'event' ? first : null
  return {
    event: own.event ?? (meeting && meetingEvent(meeting, words)),
    links: [
      // The policy of this page shows only the posts of who presented the slides.
      ...own.links
        .map((link) => linkRowOf(link, words))
        .map((link) => (link.to === 'site' ? { ...link, post: null } : link)),
      ...view.meetings
        .filter((other) => other !== meeting)
        .map(({ kind, href, address, heading, community }) => {
          const title = shownWords(heading ?? address, words)
          const under = shownWords(community?.name ?? '', words)
          return {
            kind,
            to: 'page' as const,
            href,
            title: title.text,
            original: title.original,
            under: under.text || null,
            underOriginal: under.original,
          }
        }),
      ...view.posts.map((href) =>
        site(
          href,
          lang === 'ja' ? '発表者の投稿' : 'Presenter’s post',
          xPostId(href),
        ),
      ),
      ...(view.player ? [site(view.source, originalLabel(lang))] : []),
    ],
  }
}

export function externalDocumentBody(view: DocumentView, lang: Lang) {
  const { author } = view
  const notes = view.sticky?.notes
  const place = placeAndLinks(view, lang)
  const event = viewerEvent(place.event, lang)
  const marks = documentActions(view, lang)
  return (
    <>
      {view.previewBand}
      {slidePageFrame({
        author:
          'presenter' in author
            ? viewerPresenter(author.presenter, event)
            : viewerAuthor(author, {
                event,
                edit: !marks && editLink(view, lang),
                actions: marks,
              }),
        stage: <div class="stage">{documentStage(view, lang)}</div>,
        note: view.sticky && (
          <div class="viewer-note">
            {stickyControls(view, view.sticky, lang)}
          </div>
        ),
        head: (
          <>
            <div class="viewer-title" id={SLIDE_TITLE}>
              <h1>{view.title}</h1>
            </div>
            {notes && (
              <>
                <NotesTabs
                  __instanceId="NotesTabs_external"
                  lang={lang}
                  hasNotes={notes.length > 0}
                />
                <ViewerNotes
                  __instanceId="ViewerNotes_external"
                  lang={lang}
                  title={view.title}
                  slide={null}
                  page={null}
                  first={[...notes]}
                  canPutAway={canPutAway(view)}
                  {...notesOf(view)}
                />
              </>
            )}
          </>
        ),
        hasNotes: Boolean(notes?.length),
        canPutAway: canPutAway(view),
        words: (
          <>
            {view.description && (
              <p class="viewer-description">{view.description}</p>
            )}
            {viewerLinksFrame(place.links, lang, true)}
            {view.posts.some((post) => xPostId(post)) && (
              <ViewerPostFrames __instanceId="ViewerPostFrames_external" />
            )}
            {view.article}
          </>
        ),
        lists: view.related,
      })}
      {notes && (
        <NoteUndoToast __instanceId="NoteUndoToast_external" lang={lang} />
      )}
      {linkCheckPrompt(lang)}
    </>
  )
}
