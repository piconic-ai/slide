import { html } from 'hono/html'
import { messages, type Lang } from '../site/i18n'
import { communityActionPath } from './community'
import { communityStyle } from './community-style'
import type {
  ExternalTalkFields,
  ExternalTalkEdit,
} from './external-talk-input'

const text = messages({
  ja: {
    edit: '編集',
    editTitle: '外部のスライドを編集',
    save: '保存する',
    remove: '取り外す',
    add: 'スライドを足す',
    localHelp:
      '公開中の slide.community の資料を紐づけます。題名と発表者は資料から取得します。',
    meetingUrl: '回の URL',
    url: 'スライドの URL',
    title: '題名',
    presenter: '発表者名（任意）',
    presenterPostUrl: '発表者本人の告知投稿の URL（任意）',
    stale:
      '最新の掲載内容を表示しました。スライドの URL を確認してから、もう一度編集してください。',
    saved: '外部のスライドを追加しました。',
    problems: {
      meetingUrl:
        'コミュニティの紐づけ用リンクに合う回の URL を入れてください。',
      url: '利用者名やパスワードを含まない HTTP または HTTPS の URL を入れてください。',
      title: '題名は必須です。100 文字以内で入れてください。',
      presenter: '発表者名は 50 文字以内で入れてください。',
      presenterPostUrl:
        '告知投稿には、利用者名やパスワードを含まない HTTP または HTTPS の URL を入れてください。',
      unavailable: '公開中のスライドの URL を入れてください。',
      duplicate: 'このスライドはこの回にすでにあります。',
      full: '外部のスライドは 1 回に 100 本までです。',
    },
  },
  en: {
    edit: 'Edit',
    editTitle: 'Edit external slide',
    save: 'Save',
    remove: 'Remove',
    add: 'Add a slide',
    localHelp:
      'Link a public slide.community deck. Its title and author come from the deck.',
    meetingUrl: 'Gathering URL',
    url: 'Slide URL',
    title: 'Title',
    presenter: 'Presenter (optional)',
    presenterPostUrl: 'Presenter’s announcement URL (optional)',
    stale:
      'Review the slide URL in the latest listing below before editing again.',
    saved: 'External slide added.',
    problems: {
      meetingUrl:
        'Enter a gathering URL that matches a link for this community.',
      url: 'Enter an HTTP or HTTPS URL without a username or password.',
      title: 'Enter a title of up to 100 characters.',
      presenter: 'Use up to 50 characters for the presenter.',
      presenterPostUrl:
        'Enter an HTTP or HTTPS post URL without a username or password.',
      unavailable: 'Enter the URL of a public slide.',
      duplicate: 'This slide is already in this gathering.',
      full: 'A gathering can have up to 100 external slides.',
    },
  },
})

export const externalAddPath = (id: number) =>
  communityActionPath(id, 'external-talks/new')
export const externalAddTitle = (lang: Lang) => text[lang].add
export const externalAddLink = (
  id: number,
  lang: Lang,
  entry?: Readonly<{
    meetingUrl: string
    fromGathered: boolean
    communityName?: string
    returnTo: string
    appearance?: 'text'
  }>,
) => {
  const query = new URLSearchParams()
  if (entry) {
    query.set('meetingUrl', entry.meetingUrl)
    if (entry.fromGathered) query.set('from', 'gathered')
    query.set('returnTo', entry.returnTo)
  }
  return html`<a
    class="${entry?.appearance === 'text' ? 'community-add-external' : 'button-secondary'}"
    href="${externalAddPath(id)}${entry ? '?' + query : ''}"
    >${text[lang].add}${entry?.communityName ? ` (${entry.communityName})` : ''}</a
  >`
}

const talkField = (
  field: keyof ExternalTalkFields,
  value: string,
  lang: Lang,
  problem: keyof typeof text.ja.problems | 'stale' | null = null,
  titleOptional = false,
) => {
  const error =
    problem === field ||
    (field === 'url' && (problem === 'duplicate' || problem === 'unavailable'))
      ? text[lang].problems[problem]
      : null
  return html`<div class="field">
    <label for="talk-${field}">${text[lang][field]}</label>
    <input
      id="talk-${field}"
      name="${field}"
      type="${field === 'url' || field.endsWith('Url') ? 'url' : 'text'}"
      value="${value}"
      ${field === 'presenter' || field === 'presenterPostUrl' || (field === 'title' && titleOptional) ? '' : 'required'}
      ${error && html`aria-invalid="true" aria-describedby="talk-${field}-error"`}
    />
    ${error && html`<p class="field-error" id="talk-${field}-error" role="alert">${error}</p>`}
  </div>`
}

export function externalAddBody(
  id: number,
  fields: ExternalTalkFields,
  notice: keyof typeof text.ja.problems | 'saved' | null,
  lang: Lang,
  fromGathered = '',
  returnTo: string | null = null,
) {
  const t = text[lang]
  const problem = notice === 'saved' ? null : notice
  return html`${communityStyle}
    <div class="community-form-page">
      <h1>${t.add}</h1>
      ${notice === 'saved' ? html`<p role="status" class="notice-success">${t.saved}</p>` : notice === 'full' ? html`<p role="alert" class="field-error">${t.problems[notice]}</p>` : ''}
      <form
        class="community-form"
        data-add-slide
        method="post"
        action="${externalAddPath(id)}${returnTo ? '?' + new URLSearchParams({ returnTo }) : ''}"
      >
        ${fromGathered && html`<input type="hidden" name="fromGathered" value="${fromGathered}" />`}
        ${talkField('meetingUrl', fields.meetingUrl, lang, problem)}
        ${talkField('url', fields.url, lang, problem)}
        <div data-local-slide-help hidden>
          <p>${t.localHelp}</p>
          <p data-local-slide-preview role="status"></p>
        </div>
        <div data-external-slide-fields>
          ${talkField('title', fields.title, lang, problem, true)}
          ${talkField('presenter', fields.presenter, lang, problem)}
          ${talkField('presenterPostUrl', fields.presenterPostUrl ?? '', lang, problem)}
        </div>
        <button type="submit" class="button-primary">${t.add}</button>
      </form>
    </div>`
}

export function talkActionPath(
  id: number,
  talk: number,
  action: 'edit' | 'remove',
  returnTo?: string,
) {
  const path = communityActionPath(id, `external-talks/${talk}/${action}`)
  return returnTo ? path + '?' + new URLSearchParams({ returnTo }) : path
}

export const externalRemoveTitle = (lang: Lang) =>
  lang === 'ja' ? '掲載を削除' : 'Remove listing'

export function externalRemoveBody(
  id: number,
  talk: number,
  title: string,
  back: string,
  lang: Lang,
) {
  return html`${communityStyle}
    <div class="community-form-page">
      <h1>${externalRemoveTitle(lang)}</h1>
      <p>
        ${lang === 'ja' ? `「${title}」をこの回の一覧から削除しますか？ 配布元のスライドはそのまま残ります。` : `Remove “${title}” from this gathering? The original slides will remain on the provider’s site.`}
      </p>
      <form
        method="post"
        class="community-form"
        action="${talkActionPath(id, talk, 'remove', back)}"
      >
        <button type="submit" class="button-danger">
          ${lang === 'ja' ? '削除する' : 'Remove'}
        </button>
        <a href="${back}">${lang === 'ja' ? 'キャンセル' : 'Cancel'}</a>
      </form>
    </div>`
}

export const externalEditTitle = (lang: Lang) => text[lang].editTitle

export function externalEditBody(
  id: number,
  talk: number,
  fields: ExternalTalkEdit & { originalUrl: string },
  problem: keyof ExternalTalkEdit | 'duplicate' | 'stale' | null,
  lang: Lang,
  returnTo?: string,
) {
  const t = text[lang]
  return html`${communityStyle}
    <div class="community-form-page">
      <h1>${t.editTitle}</h1>
      ${problem === 'stale' && html`<p class="field-error" role="alert">${t.stale}</p>`}
      <form
        method="post"
        class="community-form"
        action="${talkActionPath(id, talk, 'edit', returnTo)}"
      >
        <input type="hidden" name="originalUrl" value="${fields.originalUrl}" />
        ${talkField('url', fields.url, lang, problem)}
        ${talkField('title', fields.title, lang, problem)}
        ${talkField('presenter', fields.presenter, lang, problem)}
        ${talkField('presenterPostUrl', fields.presenterPostUrl ?? '', lang, problem)}
        <button type="submit" class="button-primary">${t.save}</button>
      </form>
      <a href="${talkActionPath(id, talk, 'remove', returnTo)}">${t.remove}</a>
    </div>`
}
