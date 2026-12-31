/** @jsxImportSource hono/jsx */
import { CommunityLinkRows } from '@/components/CommunityLinkRows'
import type { Handle } from '../share/handle'
import { messages, type Lang } from '../site/i18n'
import { MAX_COMMUNITY_LINKS, type LinkRefusal } from './link-rules'

/** What is wrong with one link field: its form, or another community holds it. */
export type LinkProblem =
  | Readonly<{ kind: 'refused'; reason: LinkRefusal }>
  | Readonly<{ kind: 'taken'; handle: Handle }>

/** One link field as the form draws it. */
export type LinkFieldView = Readonly<{
  value: string
  problem: LinkProblem | null
}>

/** Why the list as a whole was refused, shown under the last field. */
export type LinkListProblem = 'none' | 'too_many'

const text = messages({
  ja: {
    label: 'スライドの自動紐づけ用リンク',
    intro:
      'イベントを募集しているグループのページか、コミュニティで作っている GitHub のリポジトリの URL を入れてください。そのグループのイベントで発表されたスライドや、関連リンクにそのリポジトリを入れたスライドが、このコミュニティに自動で集まります。',
    forms: 'サービスごとの URL の形',
    connpass: 'https://グループ名.connpass.com/',
    luma: 'カレンダーの「iCal で購読」の URL(https://api.luma.com/ics/get?entity=calendar&id=cal-…)',
    doorkeeper: 'https://グループ名.doorkeeper.jp/',
    github: 'GitHub のリポジトリ',
    githubForm: 'https://github.com/<owner>/<repo>',
    own: '自前のサイト',
    ownForm: 'https://ホスト名/',
  },
  en: {
    label: 'Links that gather slides',
    intro:
      'Enter the page of the group that holds your events, or your community’s GitHub repository. Slides given at that group’s events, and slides with the repository among their related links, gather in this community by themselves.',
    forms: 'The address for each service',
    connpass: 'https://group-name.connpass.com/',
    luma: 'The calendar’s “Subscribe with iCal” address (https://api.luma.com/ics/get?entity=calendar&id=cal-…)',
    doorkeeper: 'https://group-name.doorkeeper.jp/',
    github: 'GitHub repository',
    githubForm: 'https://github.com/<owner>/<repo>',
    own: 'Your own site',
    ownForm: 'https://host-name/',
  },
})

/**
 * The rows of a community's links, as many as it may have, with those that are typed in
 * sight. `saved` is what is saved of them, on a form that changes a community.
 */
export const linkRows = (
  fields: readonly LinkFieldView[],
  listProblem: LinkListProblem | null,
  lang: Lang,
  saved?: readonly string[],
) => {
  const rows = Array.from(
    { length: Math.max(MAX_COMMUNITY_LINKS, fields.length) },
    (_, index) => {
      const field = fields[index] ?? { value: '', problem: null }
      return saved ? { ...field, saved: saved[index] ?? '' } : field
    },
  )
  return (
    <CommunityLinkRows
      rows={rows}
      shown={Math.max(1, fields.length)}
      most={MAX_COMMUNITY_LINKS}
      problem={listProblem}
      lang={lang}
    />
  )
}

/**
 * The fields of a community's links on the form that makes one: what they do, the
 * address for each service, and the rows.
 */
export function linkFields(
  fields: readonly LinkFieldView[],
  listProblem: LinkListProblem | null,
  lang: Lang,
) {
  const t = text[lang]
  return (
    <fieldset class="community-links">
      <legend class="field-label">{t.label}</legend>
      <p class="field-note">{t.intro}</p>
      <dl class="community-link-forms" aria-label={t.forms}>
        <dt>connpass</dt>
        <dd>
          <code>{t.connpass}</code>
        </dd>
        <dt>Luma</dt>
        <dd>
          <code>{t.luma}</code>
        </dd>
        <dt>Doorkeeper</dt>
        <dd>
          <code>{t.doorkeeper}</code>
        </dd>
        <dt>{t.github}</dt>
        <dd>
          <code>{t.githubForm}</code>
        </dd>
        <dt>{t.own}</dt>
        <dd>
          <code>{t.ownForm}</code>
        </dd>
      </dl>
      {linkRows(fields, listProblem, lang)}
    </fieldset>
  )
}

/**
 * The form's list of links after a press of "remove" or "add a link":
 * without the row removed, or with one more empty row (up to the limit).
 */
export function editedLinkFields(
  values: readonly string[],
  action: Readonly<{ remove: number | null; add: boolean }>,
): readonly LinkFieldView[] {
  const kept = values.filter((_, index) => index !== action.remove)
  const rows =
    action.add && kept.length < MAX_COMMUNITY_LINKS ? [...kept, ''] : kept
  return rows.map((value) => ({ value, problem: null }))
}
