/** @jsxImportSource hono/jsx */
import { PageInput } from '@/components/ui/input/server'
import { PageButton } from '@/components/ui/button/server'
import { routeOf } from '@/zero/shared'
import { Notice } from '@/components/Notice'
import { ExternalSlidePreview } from '@/components/ExternalSlidePreview'
import type { Lang } from '../site/i18n'
import type {
  ExternalTalkEdit,
  ExternalTalkFields,
} from './external-talk-input'
import { externalRemoveTitle, talkActionPath } from './external-talk-page'
import { talkText as text } from './external-talk-text'

type Problem = keyof typeof text.ja.problems | 'stale' | null

function TalkField(props: {
  field: keyof ExternalTalkFields
  value: string
  lang: Lang
  problem: Problem
  optional?: boolean
}) {
  const { field, lang, problem } = props
  const error =
    problem === field ||
    (field === 'url' && (problem === 'duplicate' || problem === 'unavailable'))
      ? text[lang].problems[problem]
      : null
  const id = 'talk-' + field
  return (
    <div class="field">
      <label for={id}>{text[lang][field]}</label>
      <PageInput
        id={id}
        name={field}
        type={field === 'url' || field.endsWith('Url') ? 'url' : 'text'}
        value={props.value}
        required={!props.optional}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={error ? id + '-error' : undefined}
      />
      {error && (
        <p class="field-error" id={id + '-error'} role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

function Details(props: {
  fields: ExternalTalkEdit
  lang: Lang
  problem: Problem
  optionalTitle?: boolean
}) {
  return (
    <>
      <TalkField
        field="title"
        value={props.fields.title}
        lang={props.lang}
        problem={props.problem}
        optional={props.optionalTitle}
      />
      <TalkField
        field="presenter"
        value={props.fields.presenter}
        lang={props.lang}
        problem={props.problem}
        optional
      />
      <TalkField
        field="presenterPostUrl"
        value={props.fields.presenterPostUrl ?? ''}
        lang={props.lang}
        problem={props.problem}
        optional
      />
    </>
  )
}

export function externalAddBody(
  id: number,
  fields: ExternalTalkFields,
  notice: Exclude<Problem, 'stale'> | 'saved',
  lang: Lang,
  fromGathered = '',
  returnTo: string | null = null,
  initialPreview = '',
) {
  const t = text[lang]
  const params = { id: String(id) }
  const problem = notice === 'saved' ? null : notice
  return (
    <div class="community-form-page">
      <h1>{t.add}</h1>
      {notice === 'saved' && (
        <Notice role="status" tone="success">
          {t.saved}
        </Notice>
      )}
      {notice === 'full' && (
        <p role="alert" class="field-error">
          {t.problems.full}
        </p>
      )}
      <form
        class="community-form"
        method="post"
        action={routeOf('POST /communities/:id/external-talks/new', {
          params,
          query: returnTo ? { returnTo } : {},
        })}
      >
        {fromGathered && (
          <input type="hidden" name="fromGathered" value={fromGathered} />
        )}
        <TalkField
          field="meetingUrl"
          value={fields.meetingUrl}
          lang={lang}
          problem={problem}
        />
        <ExternalSlidePreview
          initialPreview={initialPreview}
          endpoint={routeOf('GET /communities/:id/external-talks/new/preview', {
            params,
          })}
          help={t.localHelp}
        >
          <>
            <TalkField
              field="url"
              value={fields.url}
              lang={lang}
              problem={problem}
            />
            <div data-external-slide-fields="">
              <Details
                fields={fields}
                lang={lang}
                problem={problem}
                optionalTitle
              />
            </div>
          </>
        </ExternalSlidePreview>
        <PageButton type="submit">{t.add}</PageButton>
      </form>
    </div>
  )
}

export function externalEditBody(
  id: number,
  talk: number,
  fields: ExternalTalkEdit & { originalUrl: string },
  problem: keyof ExternalTalkEdit | 'duplicate' | 'stale' | null,
  lang: Lang,
  returnTo?: string,
) {
  const t = text[lang]
  return (
    <div class="community-form-page">
      <h1>{t.editTitle}</h1>
      {problem === 'stale' && (
        <p class="field-error" role="alert">
          {t.stale}
        </p>
      )}
      <form
        method="post"
        class="community-form"
        action={routeOf('POST /communities/:id/external-talks/:talk/edit', {
          params: { id: String(id), talk: String(talk) },
          query: returnTo ? { returnTo } : {},
        })}
      >
        <input type="hidden" name="originalUrl" value={fields.originalUrl} />
        <TalkField
          field="url"
          value={fields.url}
          lang={lang}
          problem={problem}
        />
        <Details fields={fields} lang={lang} problem={problem} />
        <PageButton type="submit">{t.save}</PageButton>
      </form>
      <a href={talkActionPath(id, talk, 'remove', returnTo)}>{t.remove}</a>
    </div>
  )
}

export function externalRemoveBody(
  id: number,
  talk: number,
  title: string,
  back: string,
  lang: Lang,
) {
  return (
    <div class="community-form-page">
      <h1>{externalRemoveTitle(lang)}</h1>
      <p>
        {lang === 'ja'
          ? `「${title}」をこの回の一覧から削除しますか？ 配布元のスライドはそのまま残ります。`
          : `Remove “${title}” from this gathering? The original slides will remain on the provider’s site.`}
      </p>
      <form
        method="post"
        class="community-form"
        action={routeOf('POST /communities/:id/external-talks/:talk/remove', {
          params: { id: String(id), talk: String(talk) },
          query: back ? { returnTo: back } : {},
        })}
      >
        <PageButton type="submit" variant="destructive">
          {lang === 'ja' ? '削除する' : 'Remove'}
        </PageButton>
        <a href={back}>{lang === 'ja' ? 'キャンセル' : 'Cancel'}</a>
      </form>
    </div>
  )
}
