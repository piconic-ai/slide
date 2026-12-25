/** @jsxImportSource hono/jsx */
import { PreferenceSwitch } from '@/components/PreferenceSwitch'
import { routeOf } from '@/zero/shared'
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
    receiving: '受け取るお知らせ',
    failed: '変更を保存できませんでした。もう一度お試しください。',
  },
  en: {
    notificationKinds: {
      cited: 'Your slides were cited',
      followee_published: 'Someone you follow published slides',
      followed: 'Someone followed you',
      community_published: 'New slides in communities you follow',
    },
    receiving: 'Notifications you receive',
    failed: 'Could not save this preference. Try again.',
  },
})
export function notificationPreferences(
  optOuts: readonly NotificationKind[],
  lang: Lang,
) {
  const t = text[lang]
  return (
    <section class="panel" id="notifications">
      <h2>{notificationsTitle(lang)}</h2>
      <ul class="preference-list" role="list" aria-label={t.receiving}>
        {DELIVERED_KINDS.map((kind) => (
          <li>
            <PreferenceSwitch
              id={`receive-${kind}`}
              label={t.notificationKinds[kind]}
              action={routeOf('POST /notifications/preferences')}
              name="receive"
              kind={kind}
              initial={!optOuts.includes(kind)}
              failed={t.failed}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}
