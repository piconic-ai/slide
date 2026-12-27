/** @jsxImportSource hono/jsx */
import { routeOf } from '@/zero/shared'
import { CommunityLogo } from '@/components/CommunityLogo'
import { DeckCover } from '@/components/DeckCover'
import { EmptyState } from '@/components/EmptyState'
import { PersonFace } from '@/components/PersonFace'
import type { Child } from 'hono/jsx'
import { logoInput } from '../communities/logo'
import { smallCoverPath } from '../covers/small-cover-path'
import { timeAgo } from '../share/dates'
import { deckName } from '../share/list-pages'
import { profilePath, sharePath } from '../share/path'
import { messages, type Lang } from '../site/i18n'
import type { Notification } from './notification'

const text = messages({
  ja: {
    title: 'お知らせ',
    withUnread: (count: number) => `お知らせ(${count})`,
    cited: (actor: Child, target: string): Child => (
      <>
        {actor} さんが「{target}」を引用しました
      </>
    ),
    published: (actor: Child): Child => (
      <>{actor} さんが、新しいスライドを公開しました</>
    ),
    communityPublished: (community: Child, actor: string): Child => (
      <>
        {community} に、{actor} さんのスライドがふえました
      </>
    ),
    followed: (actor: Child): Child => (
      <>{actor} さんが、あなたをフォローしました</>
    ),
    new: '新着',
    empty: 'お知らせはありません。',
    preferences: '受け取るものを選ぶ',
  },
  en: {
    title: 'Notifications',
    withUnread: (count: number) => `Notifications (${count})`,
    cited: (actor: Child, target: string): Child => (
      <>
        {actor} cited “{target}”
      </>
    ),
    published: (actor: Child): Child => <>{actor} published new slides</>,
    communityPublished: (community: Child, actor: string): Child => (
      <>
        {community} has new slides by {actor}
      </>
    ),
    followed: (actor: Child): Child => <>{actor} followed you</>,
    new: 'New',
    empty: 'No notifications.',
    preferences: 'Choose what you receive',
  },
})

export const notificationsTitle = (lang: Lang, unread = 0) =>
  unread > 0 ? text[lang].withUnread(unread) : text[lang].title

/** What happened, said in one sentence that begins with whose doing it was. */
function sentence(item: Notification, lang: Lang): Child {
  const t = text[lang]
  const actor = <b>{item.actor.name}</b>
  switch (item.kind) {
    case 'cited':
      return t.cited(actor, deckName(item.target))
    case 'followee_published':
      return t.published(actor)
    case 'community_published':
      return t.communityPublished(<b>{item.community.name}</b>, item.actor.name)
    case 'followed':
      return t.followed(actor)
  }
}

/** One of them: who, what and when, and the slide it leads to (F20-AC22). */
function notificationItem(item: Notification, lang: Lang, now: number) {
  const date = new Date(item.at * 1000)
  const deck = item.kind === 'followed' ? null : item.deck
  return (
    <li>
      <a
        class="notice"
        href={
          deck
            ? sharePath(deck.handle, deck.slug)
            : profilePath(item.actor.handle)
        }
      >
        {item.unread && (
          <span class="notice-new">
            <span class="visually-hidden">{text[lang].new}</span>
          </span>
        )}
        <span class="notice-face">
          {item.kind === 'community_published' ? (
            <CommunityLogo {...logoInput(item.community, 64)} />
          ) : (
            <PersonFace {...item.actor} />
          )}
        </span>
        <span class="notice-text">
          <span>{sentence(item, lang)}</span>{' '}
          <time datetime={date.toISOString()}>
            {timeAgo(lang, date.getTime(), now)}
          </time>
        </span>
        {deck && (
          <span class="notice-slide">
            <span class="visually-hidden">{deckName(deck)}</span>
            <DeckCover
              name={deckName(deck)}
              coverUrl={smallCoverPath(
                { kind: 'deployment', id: deck.deploymentId },
                480,
              )}
              holdName
            />
          </span>
        )}
      </a>
    </li>
  )
}

export function notificationsBody(
  items: readonly Notification[],
  lang: Lang,
  now: number,
) {
  const t = text[lang]
  return (
    <>
      <div class="notices-head">
        <h1>{t.title}</h1>
        <a
          class="button-secondary"
          href={routeOf('GET /settings') + '#notifications'}
        >
          {t.preferences}
        </a>
      </div>
      {items.length ? (
        <ul class="notices" role="list">
          {items.map((item) => notificationItem(item, lang, now))}
        </ul>
      ) : (
        <EmptyState>
          <p>{t.empty}</p>
        </EmptyState>
      )}
    </>
  )
}
