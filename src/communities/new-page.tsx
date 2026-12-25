/** @jsxImportSource hono/jsx */
import { PageField } from '@/components/ui/field/server'
import { PageInputGroup } from '@/components/ui/input-group/server'
import { fieldState } from '../site/field'
import { PageInput } from '@/components/ui/input/server'
import { PageButton } from '@/components/ui/button/server'
import { routeOf } from '@/zero/shared'
import { handleRefusalText, type HandleProblem } from '../handles/refusals'
import { HelpArticleLink } from '@/components/HelpArticleLink'
import { messages, type Lang } from '../site/i18n'
import { SERVICE_NAME } from '../site/service'
import { NAME_MAX, type NameRefusal } from './community-input'
import {
  linkFields,
  type LinkFieldView,
  type LinkListProblem,
} from './link-fields'

/** What the form to make a community shows: what was typed, and what is wrong. */
export type NewCommunityForm = Readonly<{
  handle: string
  name: string
  links: readonly LinkFieldView[]
  problems: Readonly<{
    handle: HandleProblem | null
    name: NameRefusal | null
    links: LinkListProblem | null
  }>
}>

/** The form before anything is typed; `link` fills the first link. */
export const emptyNewCommunityForm = (link: string): NewCommunityForm => ({
  handle: '',
  name: '',
  links: [{ value: link, problem: null }],
  problems: { handle: null, name: null, links: null },
})

const text = messages({
  ja: {
    title: 'コミュニティを作る',
    lead: '勉強会やカンファレンスで発表されたスライドを、1 つのページにまとめておけます。',
    handle: 'ハンドル',
    handleNote:
      '人のハンドルと同じ並びで、重なるものは使えません。あとから変えられません。',
    name: '名前',
    nameProblem: {
      empty: '名前を入力してください。',
      too_long: `名前は ${NAME_MAX} 文字までです。`,
    } satisfies Record<NameRefusal, string>,
    help: 'コミュニティについてくわしく(ヘルプ)',
    create: '作る',
    send: '送る',
  },
  en: {
    title: 'Create a community',
    lead: 'Keep the slides given at a meetup or a conference together on one page.',
    handle: 'Handle',
    handleNote:
      'Communities share handles with people, so one in use cannot be taken. It cannot be changed later.',
    name: 'Name',
    nameProblem: {
      empty: 'Enter a name.',
      too_long: `A name is ${NAME_MAX} characters at most.`,
    } satisfies Record<NameRefusal, string>,
    help: 'More about communities (help)',
    create: 'Create',
    send: 'Send',
  },
})

/**
 * A hidden first button: pressing Enter in a field sends the form as this
 * one does, not as the first "remove" would.
 */
export const defaultSubmit = (label: string) => (
  <button class="default-submit" type="submit" tabindex={-1} aria-hidden="true">
    {label}
  </button>
)

export function newCommunityBody(form: NewCommunityForm, lang: Lang) {
  const t = text[lang]
  const { problems } = form
  return (
    <div class="community-form-page">
      <h1>{t.title}</h1>
      <p class="field-note">{t.lead}</p>
      <p class="field-note">
        <HelpArticleLink
          aim="community"
          slug="create-community"
          label={t.help}
        />
      </p>
      <form
        class="community-form"
        method="post"
        action={routeOf('POST /communities/new')}
      >
        {defaultSubmit(t.create)}
        <PageField
          id="community-handle"
          label={t.handle}
          note={t.handleNote}
          error={problems.handle && handleRefusalText(lang, problems.handle)}
        >
          <PageInputGroup prefix={`${SERVICE_NAME}/@`}>
            <PageInput
              {...fieldState('community-handle', {
                note: true,
                error: problems.handle,
              })}
              name="handle"
              type="text"
              required
              maxlength={39}
              autocomplete="off"
              autocapitalize="none"
              spellcheck={false}
              value={form.handle}
            />
          </PageInputGroup>
        </PageField>
        <PageField
          id="community-name"
          label={t.name}
          error={problems.name && t.nameProblem[problems.name]}
        >
          <PageInput
            {...fieldState('community-name', { error: problems.name })}
            name="name"
            type="text"
            required
            maxlength={NAME_MAX * 2}
            value={form.name}
          />
        </PageField>
        {linkFields(form.links, problems.links, lang)}
        <PageButton type="submit">{t.create}</PageButton>
      </form>
    </div>
  )
}

export const newCommunityTitle = (lang: Lang) => text[lang].title
