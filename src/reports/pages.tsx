/** @jsxImportSource hono/jsx */
import { PageField } from '@/components/ui/field/server'
import { PageTextarea } from '@/components/ui/textarea/server'
import { PageButton } from '@/components/ui/button/server'
import { routeOf } from '@/zero/shared'
import { Notice } from '@/components/Notice'
import { eventPagePath } from '../links/link-address'
import { messages, type Lang } from '../site/i18n'
import { reportReasonSchema, type ParseReportResult } from './report'

type ReportFailure = Exclude<ParseReportResult, { kind: 'valid' }>['kind']

const text = messages({
  ja: {
    title: '通報する',
    reasons: {
      nuisance:
        '迷惑行為(偽のログイン画面、勝手に別のサイトへ飛ばす、宣伝だけの内容、不快な内容など)',
      rights: '権利侵害(他人の作品や資料を無断で使っている)',
      other: 'その他',
    },
    reasonLegend: '通報の理由',
    slideTitle: '通報するスライド',
    note: '説明(任意。「その他」のときは必須。500 文字まで)',
    received: '通報を受け付けました。',
    signInNeeded: '通報するには、ログインが必要です。',
    signIn: 'ログイン',
    back: 'スライドに戻る',
    backToMeeting: '回のページに戻る',
    backToCommunity: 'コミュニティに戻る',
    errors: {
      invalid_reason: '通報の理由を選んでください。',
      invalid_note: '説明はテキストで入力してください。',
      note_too_long: '説明は500文字以内で入力してください。',
      note_required: '「その他」を選んだときは説明を入力してください。',
    },
  },
  en: {
    title: 'Report',
    reasons: {
      nuisance:
        'Abuse (a fake sign-in screen, sending you to another site, pure advertising, offensive content, and the like)',
      rights:
        "Rights infringement (someone else's work used without permission)",
      other: 'Other',
    },
    reasonLegend: 'Reason for the report',
    slideTitle: 'The slides being reported',
    note: 'Details (optional; required for Other; up to 500 characters)',
    received: 'Your report was received.',
    signInNeeded: 'Sign in to report.',
    signIn: 'Sign in',
    back: 'Back to the slides',
    backToMeeting: 'Back to the gathering',
    backToCommunity: 'Back to the community',
    errors: {
      invalid_reason: 'Choose a reason for your report.',
      invalid_note: 'Enter the details as text.',
      note_too_long: 'Keep the details within 500 characters.',
      note_required: 'Enter details when you choose Other.',
    },
  },
})

export const reportTitle = (lang: Lang) => text[lang].title

export const reportSignInBody = (slide: string, lang: Lang) => {
  const t = text[lang]
  return (
    <>
      <h1>{t.title}</h1>
      <p>{t.signInNeeded}</p>
      <p>
        <a
          class="button-primary"
          href={routeOf('GET /login', { query: { to: slide } })}
        >
          {t.signIn}
        </a>
      </p>
    </>
  )
}

export const reportReceivedBody = (
  slide: string,
  lang: Lang,
  back: 'back' | 'backToMeeting' | 'backToCommunity' = 'back',
) => {
  const t = text[lang]
  return (
    <>
      <h1>{t.title}</h1>
      <Notice tone="success" role="status">
        {t.received}
      </Notice>
      <p>
        <a class="button-secondary" href={slide}>
          {t[back]}
        </a>
      </p>
    </>
  )
}

export const externalReportReceivedBody = (
  talk: Readonly<{ key: string; backToCommunity: string | null }>,
  lang: Lang,
) =>
  talk.backToCommunity === null
    ? reportReceivedBody(eventPagePath(talk.key), lang, 'backToMeeting')
    : reportReceivedBody(
        '/@' + encodeURIComponent(talk.backToCommunity),
        lang,
        'backToCommunity',
      )

export function reportFormBody(
  view: Readonly<
    {
      reason: string
      note: string
      error: ReportFailure | null
    } & (
      | { slide: string; embed: string }
      | { talkId: number; title: string; url: string }
    )
  >,
  lang: Lang,
) {
  const t = text[lang]
  return (
    <>
      <h1>{t.title}</h1>
      {view.error && (
        <Notice tone="danger" role="alert">
          {t.errors[view.error]}
        </Notice>
      )}
      {'embed' in view ? (
        <div class="report-slide">
          <iframe
            src={view.embed}
            title={t.slideTitle + ': ' + view.slide}
            loading="lazy"
          ></iframe>
        </div>
      ) : (
        <p>
          {view.title}
          <br />
          {view.url}
        </p>
      )}
      <form
        method="post"
        action={
          'talkId' in view
            ? routeOf('POST /reports/external/:id', {
                params: { id: String(view.talkId) },
              })
            : routeOf('POST /reports')
        }
      >
        {'slide' in view && (
          <input type="hidden" name="slide" value={view.slide} />
        )}
        <fieldset class="choices">
          <legend>{t.reasonLegend}</legend>
          {reportReasonSchema.options.map((reason) => (
            <label class="choice" key={reason}>
              <input
                type="radio"
                name="reason"
                value={reason}
                required
                checked={view.reason === reason}
              />
              <span>{t.reasons[reason]}</span>
            </label>
          ))}
        </fieldset>
        <PageField id="report-note" label={t.note}>
          <PageTextarea id="report-note" name="note" maxlength={500} rows={5}>
            {/* HTML parsers discard the first newline after the opening tag. */}
            {'\n' + view.note}
          </PageTextarea>
        </PageField>
        <PageButton type="submit">{t.title}</PageButton>
      </form>
    </>
  )
}
