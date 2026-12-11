/** @jsxImportSource hono/jsx */
import { NoteUndoToast } from '@/components/NoteUndoToast'
import { ViewerStickyNote } from '@/components/ViewerStickyNote'
import { ViewerStickyNotes } from '@/components/ViewerStickyNotes'
import { viewerNotesUrl, stickyLoginHref } from '../sticky-notes/viewer-note'
import { stickyText } from '../sticky-notes/viewer-text'
import { loginPrompt } from '../site/login-prompt'
import { externalNoteKey } from '../sticky-notes/external-key'
import { DeckCover } from '@/components/DeckCover'
import type { EventCommunityView } from './community'
import { communityCard, viewerLinkPage } from '../share/viewer-links-frame'
import { ViewerShareMenu } from '@/components/ViewerShareMenu'
import type { Child } from 'hono/jsx'
import type { Lang } from '../site/i18n'
import { linkCheckPrompt } from '../share/link-check-prompt'
import { XPostFrame } from '@/components/XPostFrame'
import { xPostId } from '../share/x-post'
import { ViewerPostFrames } from '@/components/ViewerPostFrames'

type DocumentView = {
  sticky?: { signedIn: boolean; slide: string }
  description?: string | null
  title: string
  presenter: string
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

function disputeMenu(path: string | undefined, lang: Lang) {
  if (!path) return null
  return (
    <details data-menu="">
      <summary aria-label={lang === 'ja' ? 'その他の操作' : 'More actions'}>
        ⋯
      </summary>
      <a href={path}>
        {lang === 'ja'
          ? 'この資料の作者として異議を申し立てる'
          : 'Dispute authorship of this document'}
      </a>
    </details>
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

function stickyControls(view: DocumentView, lang: Lang) {
  if (!view.sticky) return null
  const { slide, signedIn } = view.sticky
  if (!signedIn)
    return (
      <>
        <a
          class="button-secondary sticky-trigger"
          aria-label={stickyText[lang].label}
          aria-haspopup="dialog"
          data-login-prompt="sticky"
          href={stickyLoginHref(slide)}
        />
        {loginPrompt('sticky', slide, lang)}
      </>
    )
  const key = externalNoteKey(view.source, view.title, view.presenter).url
  const endpoint = '/api/sticky-notes/external'
  return (
    <ViewerStickyNote
      title={view.title}
      __instanceId="ViewerStickyNote_external"
      lang={lang}
      slide={slide}
      endpoint={endpoint}
      externalKey={key}
    />
  )
}

function stickyNotes(view: DocumentView, lang: Lang) {
  if (!view.sticky?.signedIn) return null
  const key = externalNoteKey(view.source, view.title, view.presenter).url
  return (
    <ViewerStickyNotes
      __instanceId="ViewerStickyNotes_external"
      lang={lang}
      slide={view.sticky.slide}
      endpoint={viewerNotesUrl('/api/sticky-notes/external', key)}
    />
  )
}

export function externalDocumentBody(view: DocumentView, lang: Lang) {
  return (
    <>
      {view.previewBand}
      <div class="viewer-layout" data-side="true">
        <div class="stage">{documentStage(view, lang)}</div>
        <div class="viewer-head">
          <div class="viewer-title">
            <h1>{view.title}</h1>
          </div>
          {(view.sticky || view.shareUrl || view.editPath) && (
            <div class="viewer-actions">
              {stickyControls(view, lang)}
              {view.editPath && (
                <a class="button-secondary" href={view.editPath}>
                  {lang === 'ja' ? '編集する' : 'Edit'}
                </a>
              )}
              {/* Slides readers cannot open have nothing to share (F02-AC21). */}
              {view.shareUrl && (
                <ViewerShareMenu
                  __instanceId="ViewerShareMenu_external"
                  title={view.title}
                  url={view.shareUrl}
                  embedCode={null}
                  lang={lang}
                />
              )}
              {disputeMenu(view.disputePath, lang)}
            </div>
          )}
          {stickyNotes(view, lang)}
        </div>
        <aside class="viewer-side">
          {view.description && (
            <p class="viewer-description">{view.description}</p>
          )}
          {view.presenter && <p class="viewer-author">{view.presenter}</p>}
          <section class="related-links">
            <h2>{lang === 'ja' ? '関連リンク' : 'Related links'}</h2>
            <ul>
              {view.links?.map((link) =>
                link.community && link.pagePath ? (
                  communityCard(link.community, link.pagePath, link.label)
                ) : (
                  <li>
                    {outbound(link.href, link.label)}
                    {viewerLinkPage(link.pagePath, lang)}
                  </li>
                ),
              )}
              {view.meetings.map((link) =>
                link.community ? (
                  communityCard(link.community, link.href, link.label)
                ) : (
                  <li>
                    <a class="related-link" href={link.href}>
                      {link.label}
                    </a>
                  </li>
                ),
              )}
              {view.posts.map((post) => {
                const postId = xPostId(post)
                return (
                  <li>
                    {postId !== null && (
                      <XPostFrame postId={postId} lang={lang} />
                    )}
                    {outbound(
                      post,
                      lang === 'ja' ? '発表者の投稿' : 'Presenter’s post',
                    )}
                  </li>
                )
              })}
              {view.player && (
                <li>{outbound(view.source, originalLabel(lang))}</li>
              )}
            </ul>
          </section>
          {view.posts.some((post) => xPostId(post)) && (
            <ViewerPostFrames __instanceId="ViewerPostFrames_external" />
          )}
        </aside>
        {view.article}
      </div>
      {view.sticky?.signedIn && (
        <NoteUndoToast __instanceId="NoteUndoToast_external" lang={lang} />
      )}
      {view.related}
      {linkCheckPrompt(lang)}
    </>
  )
}
