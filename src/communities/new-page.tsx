/** @jsxImportSource hono/jsx */
import { PageInput } from '@/components/ui/input/server'
import { PageButton } from '@/components/ui/button/server'
import { routeOf } from '@/zero/shared'
import { handleRefusalText, type HandleProblem } from '../handles/refusals'
import { HelpArticleLink } from '@/components/HelpArticleLink'
import { messages, type Lang } from '../site/i18n'
import { PrefixedField } from '@/components/PrefixedField'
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
        <div class="field">
          <label for="community-handle">{t.handle}</label>
          <PrefixedField prefix={`${SERVICE_NAME}/@`}>
            <PageInput
              id="community-handle"
              name="handle"
              type="text"
              required
              maxlength={39}
              autocomplete="off"
              autocapitalize="none"
              spellcheck={false}
              value={form.handle}
              aria-invalid={problems.handle ? 'true' : undefined}
              aria-describedby={
                problems.handle
                  ? 'community-handle-error community-handle-note'
                  : 'community-handle-note'
              }
            />
          </PrefixedField>
          {problems.handle && (
            <p class="field-error" id="community-handle-error">
              {handleRefusalText(lang, problems.handle)}
            </p>
          )}
          <p class="field-note" id="community-handle-note">
            {t.handleNote}
          </p>
        </div>
        <div class="field">
          <label for="community-name">{t.name}</label>
          <PageInput
            id="community-name"
            name="name"
            type="text"
            required
            maxlength={NAME_MAX * 2}
            value={form.name}
            aria-invalid={problems.name ? 'true' : undefined}
            aria-describedby={
              problems.name ? 'community-name-error' : undefined
            }
          />
          {problems.name && (
            <p class="field-error" id="community-name-error">
              {t.nameProblem[problems.name]}
            </p>
          )}
        </div>
        {linkFields(form.links, problems.links, lang)}
        <PageButton type="submit">{t.create}</PageButton>
      </form>
    </div>
  )
}

export const newCommunityTitle = (lang: Lang) => text[lang].title
