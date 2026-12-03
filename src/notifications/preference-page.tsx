/** @jsxImportSource hono/jsx */
import { RequestContext } from 'hono/jsx-renderer'
import type { Context } from 'hono'
import { html } from 'hono/html'
import { NotificationPreference } from '@/components/NotificationPreference'
import { DELIVERED_KINDS, type NotificationKind } from './notification'
import { notificationsTitle } from './pages'
import { messages, type Lang } from '../site/i18n'
const text = messages({
  ja: {
    notificationKinds: {
      cited: '自分のスライドが引用された',
      followee_published: 'フォローしている人が、スライドを公開した',
      followed: 'フォローされた',
      community_published:
        'フォローしているコミュニティに、新しいスライドが入った',
    },
    receiving: '受け取る',
    notReceiving: '受け取らない',
    enable: {
      label: '受け取るようにする',
      name: (kind: string) => `「${kind}」を受け取るようにする`,
    },
    disable: {
      label: '受け取りを止める',
      name: (kind: string) => `「${kind}」の受け取りを止める`,
    },
    failed: '変更を保存できませんでした。もう一度お試しください。',
  },
  en: {
    notificationKinds: {
      cited: 'Your slides were cited',
      followee_published: 'Someone you follow published slides',
      followed: 'Someone followed you',
      community_published: 'New slides in communities you follow',
    },
    receiving: 'Receiving',
    notReceiving: 'Not receiving',
    enable: {
      label: 'Start receiving',
      name: (kind: string) => `Start receiving “${kind}” notifications`,
    },
    disable: {
      label: 'Stop receiving',
      name: (kind: string) => `Stop receiving “${kind}” notifications`,
    },
    failed: 'Could not save this preference. Try again.',
  },
})
export function notificationPreferences(
  c: Context,
  optOuts: readonly NotificationKind[],
  lang: Lang,
) {
  const t = text[lang]
  return html`${(
    <RequestContext.Provider value={c}>
      <section class="panel" id="notifications">
        <h2>{notificationsTitle(lang)}</h2>
        <ul class="settings-rows" role="list">
          {DELIVERED_KINDS.map((kind) => {
            const label = t.notificationKinds[kind]
            return (
              <NotificationPreference
                kind={kind}
                initial={!optOuts.includes(kind)}
                label={label}
                on={t.receiving}
                off={t.notReceiving}
                enable={t.enable.label}
                disable={t.disable.label}
                enableName={t.enable.name(label)}
                disableName={t.disable.name(label)}
                failed={t.failed}
              />
            )
          })}
        </ul>
      </section>
    </RequestContext.Provider>
  )}`
}
