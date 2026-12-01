import { html } from 'hono/html'
import { messages, type Lang } from '../site/i18n'
import { communityActionPath } from './community'
import { communityStyle } from './community-style'
import { speakerDeckSourceUrl } from './external-player'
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
    add: '外部のスライドを足す',
    meetingUrl: '回の URL',
    url: 'スライドの URL',
    title: '題名',
    presenter: '発表者名（任意）',
    presenterPostUrl: '発表者本人の告知投稿の URL（任意）',
    embedCode: 'Speaker Deck の埋め込みコード（任意）',
    embedHint:
      'Speaker Deck の「Share」から「Copy iframe code」でコピーしたコードを貼ってください。',
    embedAfterSave:
      'Speaker Deck の資料は、URL を保存してからその資料の編集画面で埋め込みコードを追加できます。',
    keepPlayer:
      'スライドの URL が同じなら、空欄で保存しても登録済みのプレイヤーを引き継ぎます。',
    stale:
      '最新の掲載内容を表示しました。スライドの URL を確認してから、もう一度編集してください。',
    otherProvider:
      'この URL には Speaker Deck の埋め込みコードを設定できません。スライドの URL を確認し、もう一度保存してください。',
    saved: '外部のスライドを追加しました。',
    problems: {
      embedCode:
        'Speaker Deck の資料に対応する「Copy iframe code」のコードを貼ってください。',
      meetingUrl:
        'コミュニティの紐づけ用リンクに合う回の URL を入れてください。',
      url: '利用者名やパスワードを含まない HTTP または HTTPS の URL を入れてください。',
      title: '題名は必須です。100 文字以内で入れてください。',
      presenter: '発表者名は 50 文字以内で入れてください。',
      presenterPostUrl:
        '告知投稿には、利用者名やパスワードを含まない HTTP または HTTPS の URL を入れてください。',
      duplicate: 'このスライドはこの回にすでにあります。',
      full: '外部のスライドは 1 回に 100 本までです。',
    },
  },
  en: {
    edit: 'Edit',
    editTitle: 'Edit external slide',
    save: 'Save',
    remove: 'Remove',
    add: 'Add an external slide',
    meetingUrl: 'Gathering URL',
    url: 'Slide URL',
    title: 'Title',
    presenter: 'Presenter (optional)',
    presenterPostUrl: 'Presenter’s announcement URL (optional)',
    embedCode: 'Speaker Deck embed code (optional)',
    embedHint:
      'On Speaker Deck, choose Share, then Copy iframe code, and paste the code here.',
    embedAfterSave:
      'For a Speaker Deck slide, save its URL, then edit the slide to add the embed code.',
    keepPlayer:
      'Leave this blank to keep the current player when the slide URL is unchanged.',
    stale:
      'Review the slide URL in the latest listing below before editing again.',
    otherProvider:
      'This slide URL cannot use a Speaker Deck embed code. Check the slide URL and save again.',
    saved: 'External slide added.',
    problems: {
      embedCode:
        'Paste the code from Copy iframe code for a Speaker Deck slide.',
      meetingUrl:
        'Enter a gathering URL that matches a link for this community.',
      url: 'Enter an HTTP or HTTPS URL without a username or password.',
      title: 'Enter a title of up to 100 characters.',
      presenter: 'Use up to 50 characters for the presenter.',
      presenterPostUrl:
        'Enter an HTTP or HTTPS post URL without a username or password.',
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
  }>,
) => {
  const query = new URLSearchParams()
  if (entry) {
    query.set('meetingUrl', entry.meetingUrl)
    if (entry.fromGathered) query.set('from', 'gathered')
    query.set('returnTo', entry.returnTo)
  }
  return html`<a
    class="button-secondary"
    href="${externalAddPath(id)}${entry ? '?' + query : ''}"
    >${text[lang].add}${entry?.communityName ? ` (${entry.communityName})` : ''}</a
  >`
}

const talkField = (
  field: keyof ExternalTalkFields,
  value: string,
  lang: Lang,
  problem: keyof typeof text.ja.problems | 'stale' | null = null,
) => {
  const error =
    problem === field || (field === 'url' && problem === 'duplicate')
      ? text[lang].problems[problem]
      : null
  return html`<div class="field">
    <label for="talk-${field}">${text[lang][field]}</label>
    <input
      id="talk-${field}"
      name="${field}"
      type="${field === 'url' || field.endsWith('Url') ? 'url' : 'text'}"
      value="${value}"
      ${field === 'presenter' || field === 'presenterPostUrl' ? '' : 'required'}
      ${error && html`aria-invalid="true" aria-describedby="talk-${field}-error"`}
    />
    ${error && html`<p class="field-error" id="talk-${field}-error" role="alert">${error}</p>`}
  </div>`
}

const embedField = (
  fields: { url: string; embedCode: string },
  lang: Lang,
  invalid: boolean,
  editing = false,
) => {
  const t = text[lang]
  const visible = speakerDeckSourceUrl(fields.url) !== null
  return html`${!visible && html`<noscript><p>${t.embedAfterSave}</p></noscript>`}
    ${invalid && !visible && html`<p class="field-error" role="alert">${t.otherProvider}</p>`}
    <div class="field" id="talk-embed-field" ${!visible && 'hidden'}>
      <label for="talk-embedCode">${t.embedCode}</label>
      <textarea
        id="talk-embedCode"
        name="embedCode"
        rows="3"
        ${!visible && 'disabled'}
        aria-describedby="talk-embed-help${invalid && visible ? ' talk-embed-error' : ''}"
        ${invalid && visible && html`aria-invalid="true"`}
      >
${visible ? fields.embedCode : ''}</textarea>
      <p id="talk-embed-help">${t.embedHint} ${editing ? t.keepPlayer : ''}</p>
      ${invalid && visible && html`<p id="talk-embed-error" class="field-error" role="alert">${t.problems.embedCode}</p>`}
    </div>`
}

export function externalAddBody(
  id: number,
  fields: ExternalTalkFields & { embedCode: string },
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
        method="post"
        action="${externalAddPath(id)}${returnTo ? '?' + new URLSearchParams({ returnTo }) : ''}"
      >
        ${fromGathered && html`<input type="hidden" name="fromGathered" value="${fromGathered}" />`}
        ${(['meetingUrl', 'url', 'title', 'presenter'] as const).map((field) =>
          talkField(field, fields[field], lang, problem),
        )}
        ${talkField('presenterPostUrl', fields.presenterPostUrl ?? '', lang, problem)}
        ${embedField(fields, lang, notice === 'embedCode')}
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
  fields: ExternalTalkEdit & { embedCode: string; originalUrl: string },
  problem: keyof ExternalTalkEdit | 'duplicate' | 'embedCode' | 'stale' | null,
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
        ${embedField(fields, lang, problem === 'embedCode', true)}
        <button type="submit" class="button-primary">${t.save}</button>
      </form>
      <a href="${talkActionPath(id, talk, 'remove', returnTo)}">${t.remove}</a>
    </div>`
}
