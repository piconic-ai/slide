/** @jsxImportSource hono/jsx */
import { EmptyState } from '@/components/EmptyState'
import { messages, type Lang } from '../site/i18n'
import { SlideCard } from '@/components/SlideCard'
import { ListTitles } from '@/components/ListTitles'
import {
  listTitleRequest,
  type CommunityTitleTranslation,
} from './list-title-translation'
import type { ReceiveCaps } from '../translations/receive-caps'
import type { PresentedAt } from '../events/store'
import { presentedDeck } from '../site/listed-slide'
import { type KeptSlides, inLanguage } from '../site/shown-slide'
import type { KeptWords } from '../translations/shown-words'
import { type CitationList } from './path'
import type { KeptCovers } from './cover'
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

/** What a profile shows under its tabs: the slides, or one of its lists. */
export type ProfileView =
  | Readonly<{
      kind: 'slides'
      decks: readonly ProfileDeck[]
      translationCaps?: ReceiveCaps
      kept?: KeptSlides
      /** What is kept of the names of the gatherings under them. */
      words?: KeptWords
      /** Where each was presented, by its ID; one that is left out, nowhere. */
      presentedAt: ReadonlyMap<string, PresentedAt>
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
      kept?: KeptCovers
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
  authorName: string | null,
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
    slide: inLanguage(
      presentedDeck(
        { ...deck, authorName },
        view.presentedAt.get(deck.deckId),
        view.words,
      ),
      view.kept,
    ),
    translation: listTitleRequest(deck, lang, caps ?? null) ?? undefined,
  }))
  const firstCover = cards.findIndex(({ slide }) => slide.cover !== null)
  return (
    <>
      {caps && cards.some((card) => card.translation) && (
        <ListTitles target={lang} {...caps} />
      )}
      <div data-list-panel="">
        <ul class="slide-list" aria-label={profileTabName('slides', lang)}>
          {cards.map(({ slide, translation }, n) => (
            <SlideCard
              slide={slide}
              first={n === firstCover}
              translation={translation}
            />
          ))}
        </ul>
      </div>
    </>
  )
}

/** What a profile shows under its tabs: the open part, in its section. */
function openPart(
  handle: Handle,
  counts: ProfileCounts,
  authorName: string | null,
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
      return (
        <section class="published">
          {profileSlides(view, authorName, lang)}
        </section>
      )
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
      {openPart(
        handle,
        author.counts,
        author.profile?.name ?? null,
        view,
        lang,
      )}
    </>
  )
}
