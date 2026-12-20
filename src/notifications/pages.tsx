/** @jsxImportSource hono/jsx */
import { routeOf } from '@/zero/shared'
import { EmptyState } from '@/components/EmptyState'
import { dayFormats } from '../share/dates'
import { deckName } from '../share/list-pages'
import { profilePath, sharePath } from '../share/path'
import { messages, type Lang } from '../site/i18n'
import type { Notification } from './notification'

const text = messages({
  ja: {
    title: 'お知らせ',
    withUnread: (count: number) => `お知らせ(${count})`,
    cited: (actor: string, deck: string, target: string) =>
      `@${actor} さんのスライド「${deck}」が、あなたのスライド「${target}」を引用しました`,
    published: (actor: string, deck: string) =>
      `@${actor} さんが、スライド「${deck}」を公開しました`,
    communityPublished: (community: string, actor: string, deck: string) =>
      `「${community}」に、@${actor} さんのスライド「${deck}」が入りました`,
    followed: (actor: string) => `@${actor} さんに、フォローされました`,
    new: '新着',
    empty: 'お知らせはありません。',
    preferences: '受け取るお知らせを選ぶ',
  },
  en: {
    title: 'Notifications',
    withUnread: (count: number) => `Notifications (${count})`,
    cited: (actor: string, deck: string, target: string) =>
      `@${actor}'s slides “${deck}” cite your slides “${target}”`,
    published: (actor: string, deck: string) => `@${actor} published “${deck}”`,
    communityPublished: (community: string, actor: string, deck: string) =>
      `@${actor}’s slides “${deck}” are now in ${community}`,
    followed: (actor: string) => `@${actor} followed you`,
    new: 'New',
    empty: 'No notifications.',
    preferences: 'Choose what you receive',
  },
})

export const notificationsTitle = (lang: Lang, unread = 0) =>
  unread > 0 ? text[lang].withUnread(unread) : text[lang].title

function notificationLink(
  item: Notification,
  lang: Lang,
): { href: string; label: string } {
  const t = text[lang]
  switch (item.kind) {
    case 'cited':
      return {
        href: sharePath(item.deck.handle, item.deck.slug),
        label: t.cited(
          item.actor.handle,
          deckName(item.deck),
          deckName(item.target),
        ),
      }
    case 'followee_published':
      return {
        href: sharePath(item.deck.handle, item.deck.slug),
        label: t.published(item.actor.handle, deckName(item.deck)),
      }
    case 'community_published':
      return {
        href: sharePath(item.deck.handle, item.deck.slug),
        label: t.communityPublished(
          item.community.name,
          item.actor.handle,
          deckName(item.deck),
        ),
      }
    case 'followed':
      return {
        href: profilePath(item.actor.handle),
        label: t.followed(item.actor.handle),
      }
  }
}

function notificationItem(item: Notification, lang: Lang) {
  const date = new Date(item.at * 1000)
  const { href, label } = notificationLink(item, lang)
  return (
    <li class={item.unread ? 'unread' : undefined}>
      <a class="notification-item" href={href}>
        {item.unread && <span class="unread-dot" aria-hidden="true"></span>}
        <span class="notification-message">{label}</span>{' '}
        <span class="notification-meta">
          <time datetime={date.toISOString()}>
            {dayFormats[lang].format(date)}
          </time>{' '}
          {item.unread && <span class="new-badge">{text[lang].new}</span>}
        </span>
      </a>
    </li>
  )
}

export function notificationsBody(items: readonly Notification[], lang: Lang) {
  const t = text[lang]
  return (
    <div class="narrow">
      <h1>{t.title}</h1>
      {items.length ? (
        <>
          <ul class="notification-list" role="list">
            {items.map((item) => notificationItem(item, lang))}
          </ul>
          <p>
            <a href={routeOf('GET /settings') + '#notifications'}>
              {t.preferences}
            </a>
          </p>
        </>
      ) : (
        <EmptyState>
          <p>{t.empty}</p>
          <p>
            <a class="cta" href={routeOf('GET /settings') + '#notifications'}>
              {t.preferences}
            </a>
          </p>
        </EmptyState>
      )}
    </div>
  )
}
