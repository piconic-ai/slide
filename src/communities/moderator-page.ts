import type { Context } from 'hono'
import { html } from 'hono/html'
import { profilePath } from '../share/path'
import { accountPicker } from '../site/account-picker-page'
import { messages, type Lang } from '../site/i18n'
import { communityActionPath } from './community'
import type { Moderator } from './moderator-store'
import { z } from 'zod'

const noticeSchema = z.enum([
  'moderator-added',
  'moderator-already',
  'moderator-removed',
  'moderator-unknown',
  'moderator-absent',
])
export type ModeratorNotice = z.infer<typeof noticeSchema>

const text = messages({
  ja: {
    notices: {
      'moderator-added': 'モデレーターに任命しました。',
      'moderator-removed': 'モデレーターの任命を解除しました。',
      'moderator-already': 'すでにモデレーターに任命されています。',
      'moderator-unknown':
        '選択したアカウントを確認できません。検索し直してください。',
      'moderator-absent': 'この人はモデレーターに任命されていません。',
    } satisfies Record<ModeratorNotice, string>,
    title: 'モデレーター',
    scope:
      'モデレーターは、このコミュニティの回で外部スライドの追加・編集・取り外しができます。',
    handle: '任命するアカウントのハンドル',
    appoint: '任命する',
    roster: '任命中のモデレーター',
    empty: 'まだ任命されていません。',
    remove: '解除する',
    confirm: '任命を解除する',
    removeNote: (handle: string) =>
      `@${handle} のモデレーターの任命を解除します。掲載済みの資料は残ります。`,
  },
  en: {
    notices: {
      'moderator-added': 'Moderator appointed.',
      'moderator-removed': 'Moderator removed.',
      'moderator-already': 'This account is already a moderator.',
      'moderator-unknown':
        'The selected account could not be verified. Search for it again.',
      'moderator-absent': 'This account is not a moderator.',
    } satisfies Record<ModeratorNotice, string>,
    title: 'Moderators',
    scope:
      'Moderators can add, edit, and remove external slides for this community’s gatherings.',
    handle: 'Account handle',
    appoint: 'Appoint moderator',
    roster: 'Current moderators',
    empty: 'No moderators yet.',
    remove: 'Remove',
    confirm: 'Remove moderator',
    removeNote: (handle: string) =>
      `Remove @${handle} as a moderator? Previously listed slides will stay.`,
  },
})

export function moderatorsPanel(
  communityId: number,
  moderators: readonly Moderator[],
  notice: string | undefined,
  lang: Lang,
  context: Context,
) {
  const t = text[lang]
  const message = noticeSchema.safeParse(notice)
  const action = communityActionPath(communityId, 'moderators')
  return html`<section
    class="panel community-admins"
    aria-labelledby="community-moderators"
  >
    <h2 id="community-moderators">${t.title}</h2>
    <p class="field-note">${t.scope}</p>
    ${message.success ? html`<p role="status">${t.notices[message.data]}</p>` : ''}
    <form method="post" action="${action}">
      ${accountPicker(
        {
          id: 'moderator-account',
          label: t.handle,
          submitLabel: t.appoint,
          searchPath: action + '/accounts',
        },
        lang,
        context,
      )}
    </form>
    <h3>${t.roster}</h3>
    ${
      moderators.length
        ? html`<ul class="people-list">
            ${moderators.map(
              (person) =>
                html` <li class="community-admin">
                  <div class="community-admin-line">
                    <a href="${profilePath(person.handle)}"
                      >${person.name ?? '@' + person.handle}${person.name ? html`<span class="card-meta">@${person.handle}</span>` : ''}</a
                    >
                    <details>
                      <summary class="button-secondary">${t.remove}</summary>
                      <p>${t.removeNote(person.handle)}</p>
                      <form
                        method="post"
                        action="${action}/${encodeURIComponent(person.userId)}/remove"
                      >
                        <button class="button-danger">${t.confirm}</button>
                      </form>
                    </details>
                  </div>
                </li>`,
            )}
          </ul>`
        : html`<p class="field-note">${t.empty}</p>`
    }
  </section>`
}
