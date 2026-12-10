/** @jsxImportSource hono/jsx */
import { NoticeBlock } from '@/components/NoticeBlock'
import {
  ownershipDisputePath,
  registrationWords,
  type RegistrationNotice,
} from '../external-slides/notice'
import { failureMessage } from '../drops/text'
import { coverUrl } from '../share/cover'
import { dayFormats } from '../share/dates'
import { DeckCover } from '@/components/DeckCover'
import { DropZone } from '@/components/DropZone'
import { messages, type Lang } from '../site/i18n'
import { ownDeckName, ownDeckSharePath, type OwnDeck } from './own-decks'

const text = messages({
  ja: {
    title: 'スライドの管理',
    dropTitle: 'スライドをドロップして追加',
    list: 'スライドの一覧',
    updated: '更新',
    public: '公開中',
    authorOnly: '作者のみ',
    edit: '編集する',
    editNamed: (name: string) => `${name} を編集する`,
  },
  en: {
    title: 'Your slides',
    dropTitle: 'Drop slides to add them',
    list: 'List of your slides',
    updated: 'Updated',
    public: 'Public',
    authorOnly: 'Only you',
    edit: 'Edit',
    editNamed: (name: string) => `Edit ${name}`,
  },
})

/** The page title of the list of slides. */
export const deckListTitle = (lang: Lang) => text[lang].title

export const deckListDropFrame = (lang: Lang) => (
  <DropZone lang={lang} placement="list" title={text[lang].dropTitle} />
)

/** The tag saying whether readers can open a slide now. */
export const visibilityChip = (isPublic: boolean, lang: Lang) =>
  isPublic ? (
    <span class="status-chip status-public">{text[lang].public}</span>
  ) : (
    <span class="status-chip status-draft">{text[lang].authorOnly}</span>
  )

/**
 * Where a row's cover and name lead: the slide's viewer, which the author
 * can open before the slide is public. Without a handle yet, the editing
 * page.
 */
export const deckViewHref = (deck: OwnDeck, handle: string | null) =>
  handle === null || ('external' in deck && !deck.isPublic)
    ? `/my/slides/${deck.slug}`
    : ownDeckSharePath(handle, deck)

const deckRow = (
  deck: OwnDeck,
  lang: Lang,
  contentBase: URL | null,
  handle: string | null,
) => {
  const t = text[lang]
  const name = ownDeckName(deck)
  const updated = new Date(deck.updatedAt * 1000)
  const cover =
    deck.shown && contentBase
      ? coverUrl(contentBase, deck.shown.deploymentId, deck.shown.coverPath)
      : null
  const viewHref = deckViewHref(deck, handle)
  return (
    <li class="deck-row">
      <a
        class="deck-row-cover"
        href={viewHref}
        tabindex={-1}
        aria-hidden="true"
      >
        <DeckCover name={name} coverUrl={cover} />
      </a>
      <div class="deck-row-text">
        <p class="deck-row-name">
          <a href={viewHref}>{name}</a>
        </p>
        <p class="card-meta">
          {t.updated}{' '}
          <time datetime={updated.toISOString()}>
            {dayFormats[lang].format(updated)}
          </time>
        </p>
      </div>
      {visibilityChip(deck.isPublic, lang)}
      <a
        class="deck-row-edit"
        href={`/my/slides/${deck.slug}`}
        aria-label={t.editNamed(name)}
      >
        {t.edit}
      </a>
    </li>
  )
}

/**
 * The list of the author's own slides: the heading, the place to drop more,
 * then one row per slide with its cover, name, the day it last changed,
 * whether readers can open it, and the way to edit it. With no slide
 * yet, the place to drop one is all there is.
 */
export function deckListBody(
  decks: readonly OwnDeck[],
  lang: Lang,
  contentBase: URL | null,
  handle: string | null,
  registration?: RegistrationNotice,
  claimId?: string,
  availableAt?: number,
  /** The viewer already issued a code for the claimed document (F47-AC59). */
  issued = false,
) {
  const t = text[lang]
  return (
    <>
      <h1>{t.title}</h1>
      {deckListDropFrame(lang)}
      {registration && (
        // Under the URL field, as the app's other warnings look (F47-AC50).
        <NoticeBlock tone="warning" stack role="alert">
          <p>
            {registration === 'new_author_limit' && availableAt !== undefined
              ? failureMessage(
                  { reason: 'new_author_limit', availableAt },
                  lang,
                )
              : registrationWords[lang][registration]}
            {registration === 'claimed' &&
              claimId &&
              issued &&
              ' ' + registrationWords[lang].issued}
          </p>
          {registration === 'claimed' && claimId && (
            <a class="button-secondary" href={ownershipDisputePath(claimId)}>
              {issued
                ? registrationWords[lang].resume
                : registrationWords[lang].dispute}
            </a>
          )}
        </NoticeBlock>
      )}
      {decks.length > 0 && (
        <ul class="deck-rows" aria-label={t.list}>
          {decks.map((deck) => deckRow(deck, lang, contentBase, handle))}
        </ul>
      )}
    </>
  )
}
