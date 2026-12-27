/** @jsxImportSource hono/jsx */
import { PageField } from '@/components/ui/field/server'
import { fieldState } from '../site/field'
import { PageInput } from '@/components/ui/input/server'
import { PageButton } from '@/components/ui/button/server'
import { routeOf } from '@/zero/shared'
import { Notice } from '@/components/Notice'
import {
  linkLabelOf,
  MAX_LINKS,
  MAX_TITLE_LENGTH,
  siteNameOf,
  type LinkNotice,
} from '../links/link'
import { LinkIcon } from '@/components/LinkIcon'
import { kindNames } from '../links/link-parts'
import type { ShownLink } from '../links/link-page-store'
import type { StoredLink } from '../links/store'
import { FrameHelpMark } from '@/components/FrameHelpMark'
import { messages, type Lang } from '../site/i18n'
import type { DeckEvent } from '../events/deck-event'
import { editItem } from './edit-item'
import type { OpeningItem } from './edit-items'
import { placedPagesFrame, type PlacedPage } from './placed-pages-frame'

const text = messages({
  ja: {
    heading: '関連リンク',
    none: 'まだありません',
    note: `発表の録画やブログの記事など、外のページへのリンクを、スライドの題名の下に載せます。${MAX_LINKS} 件まで、足した順に並びます。`,
    url: 'URL',
    placedIn: (community: string | null) =>
      community === null
        ? 'リンクのページに並びます。'
        : `${community} のページに並びます。`,
    title: '題名',
    titleNote: '未入力の場合は、サイト名(例: zenn.dev)を出します。',
    add: '追加する',
    remove: '外す',
    removeLabel: (title: string) => `『${title}』を外す`,
    notices: {
      kind: '種類は、動画、記事、イベント、その他のどれかにしてください。',
      url_invalid:
        'URL を確かめてください。https:// で始まる、1 つの URL を入れます。',
      url_scheme: 'https:// で始まる URL だけ使えます。',
      url_credentials: 'ユーザー名やパスワードを含む URL は使えません。',
      url_too_long: 'URL が長すぎます。2,000 文字までにしてください。',
      title_missing:
        '題名に、見える文字を入れてください。空のままなら、サイト名を出します。',
      title_too_long: `題名は ${MAX_TITLE_LENGTH} 文字までにしてください。`,
      title_invalid: '題名に、改行などの制御文字は使えません。',
      full: `関連リンクは ${MAX_LINKS} 件までです。要らないものを外してから足してください。`,
      duplicate: 'すでに足してあります。',
    } satisfies Record<LinkNotice, string>,
  },
  en: {
    heading: 'Related links',
    none: 'None yet',
    note: `Links to a recording, a blog post or another page appear under the title of the slides. Up to ${MAX_LINKS}, in the order you add them.`,
    url: 'URL',
    placedIn: (community: string | null) =>
      community === null
        ? 'Listed on the page of this link.'
        : `Listed on the page of ${community}.`,
    title: 'Title',
    titleNote: 'If left blank, the site name (e.g. zenn.dev) is shown.',
    add: 'Add',
    remove: 'Remove',
    removeLabel: (title: string) => `Remove "${title}"`,
    notices: {
      kind: 'The kind must be video, article, event or other.',
      url_invalid: 'Check the URL. Enter one URL that starts with https://.',
      url_scheme: 'Only URLs that start with https:// work.',
      url_credentials: 'A URL with a user name or password cannot be used.',
      url_too_long: 'The URL is too long. Use at most 2,000 characters.',
      title_missing:
        'The title needs a character a reader can see. Leave it empty to show the site name.',
      title_too_long: `Use at most ${MAX_TITLE_LENGTH} characters for the title.`,
      title_invalid:
        'The title cannot contain line breaks or other control characters.',
      full: `Slides can have ${MAX_LINKS} related links. Remove one before you add another.`,
      duplicate: 'This link is already on the slides.',
    },
  },
})

/**
 * Where a related link is listed (F29-AC29): on the page of the community it
 * goes into, or, with no community, on its own page of links.
 */
export type LinkPlace = Readonly<{ community: string | null }>

/**
 * The place of each related link, by its id; a link listed nowhere has none.
 * An event goes into the community of its event, any other link into the
 * one holding its host while its page shows; a link in no community, an
 * event or not, has a place while its page of links shows.
 */
export const linkPlacesOf = (
  links: readonly StoredLink[],
  events: readonly DeckEvent[],
  shown: readonly ShownLink[],
): ReadonlyMap<string, LinkPlace> => {
  const places = new Map<string, LinkPlace>()
  const pages = new Map(shown.map((link) => [link.linkId, link.community]))
  for (const link of links) {
    const community =
      link.kind === 'event'
        ? events.find((event) => event.id === link.eventId)?.community?.name
        : pages.get(link.id)
    if (community) places.set(link.id, { community })
    else if (pages.has(link.id)) places.set(link.id, { community: null })
  }
  return places
}

/** Under a link that is listed somewhere, where. */
const placeOf = (place: LinkPlace | undefined, lang: Lang) =>
  place ? (
    <span class="link-row-place">{text[lang].placedIn(place.community)}</span>
  ) : (
    ''
  )

/**
 * The line of the slide's page for its related links: it names them, and opens
 * into the list with a button that removes each, the form that adds one, and
 * the pages they list the slide on. A refused add comes back with the line open
 * and the reason above the form.
 */
export const linksFrame = (
  view: Readonly<{
    slug: string
    links: readonly StoredLink[]
    /** Where each link is listed, by its id (`linkPlacesOf`). */
    places?: ReadonlyMap<string, LinkPlace>
    notice: LinkNotice | null
    /** The pages of links the slide appears on (`placedPagesOf`). */
    pages: readonly PlacedPage[]
  }>,
  open: OpeningItem | null,
  lang: Lang,
) => {
  const t = text[lang]
  return editItem(
    {
      id: 'links',
      name: t.heading,
      value: view.links.map(linkLabelOf).join(lang === 'ja' ? '、' : ', ') || (
        <span class="edit-row-note">{t.none}</span>
      ),
      open: view.notice !== null || open === 'links',
    },
    <>
      <div class="edit-item-note">
        <p class="field-note">{t.note}</p>
        <FrameHelpMark mark="deck-links" lang={lang} />
      </div>
      {view.links.length ? (
        <ul class="link-rows">
          {view.links.map((link) => (
            <li class="link-row">
              <span class="link-row-kind">
                <LinkIcon kind={link.kind} /> {kindNames[lang][link.kind]}
              </span>
              <span class="link-row-body">
                <span class="link-row-title">{linkLabelOf(link)}</span>
                {link.title === null ? (
                  ''
                ) : (
                  <span class="link-row-site">{siteNameOf(link.href)}</span>
                )}
                {placeOf(view.places?.get(link.id), lang)}
              </span>
              <form
                method="post"
                action={routeOf('POST /my/slides/:deck/links/:link/delete', {
                  params: { deck: view.slug, link: String(link.id) },
                })}
              >
                <PageButton
                  variant="outline"
                  type="submit"
                  aria-label={t.removeLabel(linkLabelOf(link))}
                >
                  {t.remove}
                </PageButton>
              </form>
            </li>
          ))}
        </ul>
      ) : null}
      {view.notice ? (
        <Notice tone="danger" role="alert">
          {t.notices[view.notice]}
        </Notice>
      ) : null}
      <form
        method="post"
        action={routeOf('POST /my/slides/:deck/links', {
          params: { deck: view.slug },
        })}
        class="link-form"
      >
        <PageField id="link-url" label={t.url}>
          <PageInput
            id="link-url"
            name="url"
            type="url"
            required
            placeholder="https://"
            autocomplete="off"
          />
        </PageField>
        <PageField id="link-title" label={t.title} note={t.titleNote}>
          <PageInput
            {...fieldState('link-title', { note: true })}
            name="title"
            autocomplete="off"
          />
        </PageField>
        <PageButton variant="outline" type="submit">
          {t.add}
        </PageButton>
      </form>
      {placedPagesFrame(view.pages, lang)}
    </>,
  )
}
