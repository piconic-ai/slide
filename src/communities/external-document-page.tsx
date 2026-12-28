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
import { communityCard, viewerLinkPage } from '../share/viewer-links-frame'
import { ViewerShareMenu } from '@/components/ViewerShareMenu'
import { MoreMenu } from '@/components/MoreMenu'
import { NotesAway } from '@/components/NotesAway'
import { NotesTabs } from '@/components/NotesTabs'
import { slidePageFrame } from '../share/slide-page-frame'
import { viewerEditLink } from '../share/viewer-actions'
import {
  viewerAuthor,
  viewerPresenter,
  type ViewerAuthorView,
} from '../share/viewer-author'
import type { Child } from 'hono/jsx'
import type { Lang } from '../site/i18n'
import { linkCheckPrompt } from '../share/link-check-prompt'
import { XPostFrame } from '@/components/XPostFrame'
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
  links?: readonly {
    href: string
    label: string
    pagePath?: string
    community?: EventCommunityView
  }[]
  meetings: readonly {
    href: string
    label: string
    /** When set, label is the heading of the linked page. */
    community?: EventCommunityView
  }[]
  cover?: boolean
  previewBand?: Child
  article?: Child
  related: Child
  posts: readonly string[]
}

const outbound = (href: string, label: string) => (
  <a
    class="related-link"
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

/** Slides that only a community has listed have no menu, and their notes stay (F47-AC64). */
const canPutAway = ({ author }: DocumentView) => 'handle' in author

function moreMenu(view: DocumentView, lang: Lang) {
  const { disputePath: path } = view
  const notes = canPutAway(view) ? view.sticky?.notes : null
  if (!path && !notes) return null
  return (
    <MoreMenu lang={lang}>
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

/** The links of the document: to other sites, and to pages of links here. */
const linksOf = (view: DocumentView, lang: Lang) => [
  ...(view.links ?? []).map((link) =>
    link.community && link.pagePath ? (
      communityCard(link.community, link.pagePath, link.label)
    ) : (
      <li>
        {outbound(link.href, link.label)}
        {viewerLinkPage(link.pagePath, lang)}
      </li>
    ),
  ),
  ...view.meetings.map((link) =>
    link.community ? (
      communityCard(link.community, link.href, link.label)
    ) : (
      <li>
        <a class="related-link" href={link.href}>
          {link.label}
        </a>
      </li>
    ),
  ),
  ...view.posts.map((post) => {
    const postId = xPostId(post)
    return (
      <li>
        {postId !== null && <XPostFrame postId={postId} lang={lang} />}
        {outbound(post, lang === 'ja' ? '発表者の投稿' : 'Presenter’s post')}
      </li>
    )
  }),
  ...(view.player
    ? [<li>{outbound(view.source, originalLabel(lang))}</li>]
    : []),
]

function documentLinks(view: DocumentView, lang: Lang) {
  const links = linksOf(view, lang)
  return (
    links.length > 0 && (
      <section class="related-links">
        <h2>{lang === 'ja' ? '関連リンク' : 'Related links'}</h2>
        <ul>{links}</ul>
      </section>
    )
  )
}

export function externalDocumentBody(view: DocumentView, lang: Lang) {
  const { author } = view
  const notes = view.sticky?.notes
  return (
    <>
      {view.previewBand}
      {slidePageFrame({
        author:
          'presenter' in author
            ? viewerPresenter(author.presenter)
            : viewerAuthor(author, {
                edit: viewerEditLink(view.editPath ?? null, lang),
                actions: documentActions(view, lang),
              }),
        stage: <div class="stage">{documentStage(view, lang)}</div>,
        note: view.sticky && (
          <div class="viewer-note">
            {stickyControls(view, view.sticky, lang)}
          </div>
        ),
        head: (
          <>
            <div class="viewer-title">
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
            {documentLinks(view, lang)}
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
