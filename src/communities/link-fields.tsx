/** @jsxImportSource hono/jsx */
import { PageInput } from '@/components/ui/input/server'
import { PageButton } from '@/components/ui/button/server'
import type { HtmlEscapedString } from 'hono/utils/html'
import { profilePath } from '../share/path'
import type { Handle } from '../share/handle'
import { messages, type Lang } from '../site/i18n'
import { SERVICE_NAME } from '../site/service'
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
    field: (n: number) => `紐づけ用リンク ${n}`,
    remove: '外す',
    removeLabel: (n: number) => `紐づけ用リンク ${n} を外す`,
    add: 'リンクを足す',
    refused: {
      invalid: 'https:// で始まる URL を入れてください。',
      not_top:
        'グループやサイトのトップの URL(https://ホスト名/)を入れてください。',
      public_host:
        'だれでも使うサイトのリンクは入れられません。グループのページか、自前のサイトのトップを入れてください。',
      luma_calendar:
        'Luma は、カレンダーの「iCal で購読」の URL を入れてください。',
      github_not_repo:
        'GitHub は、リポジトリの URL(https://github.com/<owner>/<repo>)を入れてください。',
      github_reserved:
        'GitHub のサービスのページの URL は、リポジトリではないので入れられません。',
      github_name:
        'GitHub のリポジトリの名前として使えない形です(<owner> は 39 文字まで、<repo> は 100 文字まで、末尾に .git を付けない)。',
    } satisfies Record<LinkRefusal, string>,
    taken: (link: HtmlEscapedString | Promise<HtmlEscapedString>) => (
      <>このリンクは {link} がすでに使っています。</>
    ),
    list: {
      none: '紐づけ用リンクを 1 つ以上入れてください。',
      too_many: `紐づけ用リンクは ${MAX_COMMUNITY_LINKS} 個までです。`,
    } satisfies Record<LinkListProblem, string>,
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
    field: (n: number) => `Link ${n}`,
    remove: 'Remove',
    removeLabel: (n: number) => `Remove link ${n}`,
    add: 'Add a link',
    refused: {
      invalid: 'Enter an address starting with https://.',
      not_top:
        'Enter the top page of the group or the site (https://host-name/).',
      public_host:
        'A site everyone uses cannot be a link. Enter your group’s page or the top of your own site.',
      luma_calendar:
        'For Luma, enter the calendar’s “Subscribe with iCal” address.',
      github_not_repo:
        'For GitHub, enter a repository’s address (https://github.com/<owner>/<repo>).',
      github_reserved:
        'A page of GitHub’s own is not a repository and cannot be a link.',
      github_name:
        'This is not a name a GitHub repository can have (an owner of up to 39 characters, a repository of up to 100, with no .git at the end).',
    } satisfies Record<LinkRefusal, string>,
    taken: (link: HtmlEscapedString | Promise<HtmlEscapedString>) => (
      <>{link} already uses this link.</>
    ),
    list: {
      none: 'Enter at least one link.',
      too_many: `A community can have ${MAX_COMMUNITY_LINKS} links at most.`,
    } satisfies Record<LinkListProblem, string>,
  },
})

const problemText = (problem: LinkProblem, lang: Lang) => {
  const t = text[lang]
  if (problem.kind === 'refused') return t.refused[problem.reason]
  return t.taken(
    <a href={profilePath(problem.handle)}>
      {SERVICE_NAME}/@{problem.handle}
    </a>,
  )
}

function linkRow(field: LinkFieldView, index: number, lang: Lang) {
  const t = text[lang]
  const id = `community-link-${index}`
  const errorId = `${id}-error`
  return (
    <div class="community-link-row" key={id}>
      <div class="community-link-line">
        <PageInput
          id={id}
          name="link"
          type="url"
          inputmode="url"
          autocomplete="off"
          spellcheck={false}
          maxlength={2000}
          value={field.value}
          aria-label={t.field(index + 1)}
          aria-invalid={field.problem ? 'true' : undefined}
          aria-describedby={field.problem ? errorId : undefined}
        />
        <PageButton
          variant="outline"
          type="submit"
          name="remove"
          value={String(index)}
          formnovalidate
          aria-label={t.removeLabel(index + 1)}
        >
          {t.remove}
        </PageButton>
      </div>
      {field.problem && (
        <p class="field-error" id={errorId}>
          {problemText(field.problem, lang)}
        </p>
      )}
    </div>
  )
}

/**
 * The fields of a community's links (F30-AC39): one row a link, its address
 * and a button that takes it away, and a button that adds a row, up to
 * MAX_COMMUNITY_LINKS. Both send the form back to be drawn again, so they
 * work without scripts and keep what was typed. Only a field with a problem
 * is marked, with one sentence under it.
 */
export function linkFields(
  fields: readonly LinkFieldView[],
  listProblem: LinkListProblem | null,
  lang: Lang,
) {
  const t = text[lang]
  const rows = fields.length === 0 ? [{ value: '', problem: null }] : fields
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
      {rows.map((field, index) => linkRow(field, index, lang))}
      {listProblem && (
        <p class="field-error" id="community-links-error" role="alert">
          {t.list[listProblem]}
        </p>
      )}
      {rows.length < MAX_COMMUNITY_LINKS && (
        <PageButton
          variant="outline"
          type="submit"
          name="add"
          value="link"
          formnovalidate
        >
          {t.add}
        </PageButton>
      )}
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
