/** @jsxImportSource hono/jsx */
import { routeOf } from '@/zero/shared'
import type { Handle } from '../share/handle'
import { profilePath } from '../share/path'
import type { CommunityColor } from '../site/cover-pattern'
import { FrameHelpLink } from '@/components/FrameHelpLink'
import { messages, type Lang } from '../site/i18n'
import { CommunityLogo } from '@/components/CommunityLogo'
import { logoInput } from './logo'

const text = messages({
  ja: {
    title: 'コミュニティの管理',
    createTitle: '勉強会やカンファレンスのページを作る',
    create: 'コミュニティを作る',
    createNote: '紐づけ用リンクに合うイベントの発表が、自動で集まります。',
    list: 'コミュニティの一覧',
    edit: '編集する',
    editNamed: (name: string) => `${name} を編集する`,
  },
  en: {
    title: 'Your communities',
    createTitle: 'Make a page for a meetup or a conference',
    create: 'Create a community',
    createNote:
      'Talks at events that match its links gather there by themselves.',
    list: 'List of your communities',
    edit: 'Edit',
    editNamed: (name: string) => `Edit ${name}`,
  },
})

/** A community the person runs, as its row shows it. */
export type ManagedCommunity = Readonly<{
  id: number
  handle: Handle
  name: string
  color: CommunityColor
  logoAt: number | null
}>

/** The page title of the communities a person runs. */
export const communityManageTitle = (lang: Lang) => text[lang].title

const createFrame = (lang: Lang) => {
  const t = text[lang]
  return (
    <section class="community-create">
      <p class="drop-title">{t.createTitle}</p>
      <a class="button-secondary" href={routeOf('GET /communities/new')}>
        {t.create}
      </a>
      <p class="drop-note">{t.createNote}</p>
    </section>
  )
}

const communityRow = (community: ManagedCommunity, lang: Lang) => {
  const t = text[lang]
  const page = profilePath(community.handle)
  return (
    <li class="deck-row community-row" key={community.id}>
      <a class="deck-row-cover" href={page} tabindex={-1} aria-hidden="true">
        <CommunityLogo {...logoInput(community, 48)} />
      </a>
      <div class="deck-row-text">
        <p class="deck-row-name">
          <a href={page}>{community.name}</a>
        </p>
        <p class="card-meta">@{community.handle}</p>
      </div>
      <a
        class="button-secondary deck-row-edit"
        href={page + '/edit'}
        aria-label={t.editNamed(community.name)}
      >
        {t.edit}
      </a>
    </li>
  )
}

export function communityManageBody(
  managed: readonly ManagedCommunity[],
  lang: Lang,
) {
  const t = text[lang]
  return (
    <>
      <h1>{t.title}</h1>
      <FrameHelpLink place="community-manage" lang={lang} />
      {createFrame(lang)}
      {managed.length > 0 && (
        <ul class="deck-rows" aria-label={t.list}>
          {managed.map((community) => communityRow(community, lang))}
        </ul>
      )}
    </>
  )
}
