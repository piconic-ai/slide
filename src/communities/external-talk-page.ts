import { html } from 'hono/html'
import { messages, type Lang } from '../site/i18n'
import { communityActionPath } from './community'
import { communityStyle } from './community-style'
import type { ExternalTalkFields } from './external-talk-input'

const text = messages({
  ja: {
    add: '外部のスライドを足す',
    meetingUrl: '回の URL',
    url: 'スライドの URL',
    title: '題名',
    presenter: '発表者名（任意）',
    saved: '外部のスライドを追加しました。',
    problems: {
      meetingUrl:
        'コミュニティの紐づけ用リンクに合う回の URL を入れてください。',
      url: '利用者名やパスワードを含まない HTTP または HTTPS の URL を入れてください。',
      title: '題名は必須です。100 文字以内で入れてください。',
      presenter: '発表者名は 50 文字以内で入れてください。',
      duplicate: 'このスライドはこの回にすでにあります。',
      full: '外部のスライドは 1 回に 100 本までです。',
    },
  },
  en: {
    add: 'Add an external slide',
    meetingUrl: 'Gathering URL',
    url: 'Slide URL',
    title: 'Title',
    presenter: 'Presenter (optional)',
    saved: 'External slide added.',
    problems: {
      meetingUrl:
        'Enter a gathering URL that matches a link for this community.',
      url: 'Enter an HTTP or HTTPS URL without a username or password.',
      title: 'Enter a title of up to 100 characters.',
      presenter: 'Use up to 50 characters for the presenter.',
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
  meeting?: string,
  community?: string,
  fromGathered = false,
) =>
  html`<a
    class="button-secondary"
    href="${externalAddPath(id)}${meeting ? '?meetingUrl=' + encodeURIComponent(meeting) + (fromGathered ? '&from=gathered' : '') : ''}"
    >${text[lang].add}${community ? ` (${community})` : ''}</a
  >`

export function externalAddBody(
  id: number,
  fields: ExternalTalkFields,
  notice: keyof typeof text.ja.problems | 'saved' | null,
  lang: Lang,
  fromGathered = '',
) {
  const t = text[lang]
  return html`${communityStyle}
    <div class="community-form-page">
      <h1>${t.add}</h1>
      ${notice === 'saved' ? html`<p role="status" class="notice-success">${t.saved}</p>` : notice ? html`<p role="alert" class="field-error">${t.problems[notice]}</p>` : ''}
      <form
        class="community-form"
        method="post"
        action="${externalAddPath(id)}"
      >
        ${fromGathered && html`<input type="hidden" name="fromGathered" value="${fromGathered}" />`}
        ${(['meetingUrl', 'url', 'title', 'presenter'] as const).map(
          (field) =>
            html` <div class="field">
              <label for="talk-${field}">${t[field]}</label>
              <input
                id="talk-${field}"
                name="${field}"
                type="${field === 'url' || field === 'meetingUrl' ? 'url' : 'text'}"
                value="${fields[field]}"
                ${field === 'presenter' ? '' : 'required'}
              />
            </div>`,
        )}
        <button type="submit" class="button-primary">${t.add}</button>
      </form>
    </div>`
}
