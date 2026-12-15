/** @jsxImportSource hono/jsx */
import { EmptyState } from '@/components/EmptyState'
import { deckName } from './list-pages'
import { messages, type Lang } from '../site/i18n'
import { dayFormats } from './dates'
import { coverUrl } from './cover'
import { citedNote } from '../citations/cards'
import { citedKey } from '../citations/cited-count'
import { DeckCard } from '@/components/DeckCard'
import { ListTitleTranslation } from '@/components/ListTitleTranslation'
import {
  listTitleRequest,
  type CommunityTitleTranslation,
  type ListTitle,
} from './list-title-translation'
import type { ReceiveCaps } from '../translations/receive-caps'
import { listedSlidePath } from './listed-source'
import { type CitationList } from './path'
import type { Handle } from './handle'
import {
  profileFollowForm,
  refusedFollowForm,
  type FollowState,
} from '../follows/pages'
import { profileBlockAction, type ProfileBlock } from '../blocks/pages'
import { peopleListBody } from '../follows/people-pages'
import { citationListBody } from '../citations/profile-pages'
import type { PairRow } from '../citations/pair-store'
import type { PeopleReader } from '../follows/people'
import { loginPrompt } from '../site/login-prompt'
import type { Person } from '../follows/store'
import type { PeopleList } from './path'
import type { ProfileDeck } from './store'
import { profileCard } from '../profile/pages'
import {
  profileTabName,
  profileTabs,
  profileTabPath,
  type ProfileCounts,
  type ProfileTab,
} from '../profile/profile-tabs'
import {
  communitiesListFrame,
  type CommunitiesList,
} from '../profile/community-frames'
import type { StoredProfile } from '../profile/store'

const text = messages({
  ja: {
    none: '公開中のスライドはまだありません。',
  },
  en: {
    none: 'No published slides yet.',
  },
})

/** A deck on its author's profile, where the author goes without saying. */
const profileDeck = (
  deck: ProfileDeck,
  lang: Lang,
  contentBase: URL | null,
  citedBy: number,
  translation: ListTitle | null,
) => (
  <DeckCard
    translation={translation}
    deck={{
      name: deckName(deck),
      href: listedSlidePath(deck),
      coverUrl:
        contentBase && deck.deploymentId
          ? coverUrl(contentBase, deck.deploymentId, deck.coverPath)
          : null,
    }}
  >
    <>
      <time datetime={new Date(deck.readyAt * 1000).toISOString()}>
        {dayFormats[lang].format(deck.readyAt * 1000)}
      </time>
      {citedNote(citedBy, lang)}
    </>
  </DeckCard>
)

/** What a profile shows under its tabs: the slides, or one of its lists. */
export type ProfileView =
  | Readonly<{
      kind: 'slides'
      decks: readonly ProfileDeck[]
      translationCaps?: ReceiveCaps
      contentBase: URL | null
      /** How many decks cite each, by `handle/slug`; a deck left out has none. */
      citedBy: ReadonlyMap<string, number>
    }>
  | Readonly<{
      kind: 'people'
      list: PeopleList
      people: readonly Person[]
      page: number
      /** Who looks at the list, which decides the buttons its rows have. */
      reader: PeopleReader
    }>
  | Readonly<{
      kind: 'citations'
      list: CitationList
      rows: readonly PairRow[]
      translation?: CommunityTitleTranslation
      page: number
      contentBase: URL | null
    }>
  /** The communities the author follows (F31-AC8). */
  | (Readonly<{ kind: 'communities' }> &
      Omit<CommunitiesList, 'handle' | 'total'>)

/** The title of a profile's page: the author, after the open list if any. */
export const profileTitle = (handle: Handle, view: ProfileView, lang: Lang) =>
  view.kind === 'slides'
    ? `@${handle}`
    : `${profileTabName(openTab(view), lang)} - @${handle}`

/** The tab of the part of a profile that is open. */
const openTab = (view: ProfileView): ProfileTab => {
  switch (view.kind) {
    case 'slides':
    case 'communities':
      return view.kind
    case 'people':
    case 'citations':
      return view.list
  }
}

function profileSlides(
  view: Extract<ProfileView, { kind: 'slides' }>,
  lang: Lang,
) {
  if (!view.decks.length)
    return (
      <EmptyState>
        <p>{text[lang].none}</p>
      </EmptyState>
    )
  const caps = view.translationCaps
  const cards = view.decks.map((deck) => ({
    deck,
    translation: listTitleRequest(deck, lang, caps ?? null),
  }))
  return (
    <>
      {caps && cards.some((card) => card.translation) && (
        <ListTitleTranslation target={lang} {...caps} />
      )}
      <ul class="deck-grid">
        {cards.map(({ deck, translation }) =>
          profileDeck(
            deck,
            lang,
            view.contentBase,
            view.citedBy.get(citedKey(deck.handle, deck.slug)) ?? 0,
            translation,
          ),
        )}
      </ul>
    </>
  )
}

/** What a profile shows under its tabs: the open part, in its section. */
function openPart(
  handle: Handle,
  counts: ProfileCounts,
  view: ProfileView,
  lang: Lang,
) {
  switch (view.kind) {
    case 'communities':
      return communitiesListFrame(
        { ...view, handle, total: counts.communities },
        lang,
      )
    case 'people':
      return (
        <section class="people">
          {peopleListBody({ handle, ...view, total: counts[view.list] }, lang)}
        </section>
      )
    case 'citations':
      return (
        <section class="citations-list">
          {citationListBody(
            { handle, ...view, total: counts[view.list] },
            lang,
          )}
        </section>
      )
    case 'slides':
      return <section class="published">{profileSlides(view, lang)}</section>
  }
}

/**
 * Who reads a profile, as far as its buttons go: its author, or a reader
 * who may follow (or not, `refused`: one of the two blocked the other).
 * `block` is what the ⋯ menu offers: nothing to a reader who is not signed
 * in and active, a way to block, or, once the reader blocked the author,
 * that they are blocking and where to undo it.
 */
export type ProfileReader =
  | Readonly<{ kind: 'owner' }>
  | Readonly<{
      kind: 'reader'
      follow: FollowState | 'refused'
      /** Whether the author follows this reader, who may follow them. */
      followsYou: boolean
      block: ProfileBlock
    }>

function profileMenu(action: ReturnType<typeof profileBlockAction>) {
  return (
    <details class="action-menu profile-menu" data-menu>
      <summary class="button-icon" aria-label={action.menuLabel}>
        <span aria-hidden="true">⋯</span>
      </summary>
      <div class="menu-items">
        <a href={action.href}>{action.label}</a>
      </div>
    </details>
  )
}

/** The buttons right of a profile's head: follow, then the ⋯ menu. */
function profileActions(handle: Handle, reader: ProfileReader, lang: Lang) {
  if (reader.kind === 'owner') return ''
  const follow =
    reader.follow === 'refused'
      ? refusedFollowForm(lang)
      : profileFollowForm(reader.follow, handle, lang, reader.followsYou)
  const menu =
    reader.block === 'none'
      ? ''
      : profileMenu(profileBlockAction(handle, reader.block, lang))
  if (!follow && !menu) return ''
  return (
    <div class="profile-buttons">
      {follow}
      {menu}
    </div>
  )
}

/**
 * An author's profile: who they are, the switch between their slides and
 * their lists, each tab with its count (the head has no numbers), and the
 * open one of those. The author
 * sees what a reader sees; the way to their own slides is the account menu's.
 */
export function profileBody(
  author: Readonly<{
    handle: Handle
    profile: StoredProfile | null
    counts: ProfileCounts
  }>,
  view: ProfileView,
  reader: ProfileReader,
  lang: Lang,
) {
  const { handle } = author
  const action = profileActions(handle, reader, lang)
  const asksToSignIn =
    (reader.kind === 'reader' && reader.follow === 'signed-out') ||
    (view.kind === 'people' && view.reader.kind === 'signed-out')
  return (
    <>
      {asksToSignIn &&
        loginPrompt('follow', profileTabPath(handle, openTab(view)), lang)}
      <section class="profile">
        {profileCard(
          handle,
          author.profile,
          lang,
          action,
          reader.kind === 'reader' && reader.followsYou,
        )}
      </section>
      {profileTabs(handle, author.counts, openTab(view), lang)}
      {openPart(handle, author.counts, view, lang)}
    </>
  )
}
