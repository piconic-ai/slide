/** @jsxImportSource hono/jsx */
import { RelationshipForm } from '@/components/RelationshipForm'
import { RelationshipSignIn } from '@/components/RelationshipSignIn'
import { accountTitles } from '../decks/pages'
import { routeOf } from '../app/route-of'
import type { Handle } from '../share/handle'
import { messages, type Lang } from '../site/i18n'

const text = messages({
  ja: {
    title: 'この作者をミュート',
    heading: (handle: Handle) => `@${handle} をミュートしますか？`,
    effect:
      'この作者のスライドが、あなたに表示される一覧から外れます。URL から直接開けば、読めます。ミュートは、設定で解除できます。',
    signIn: 'ミュートするには、ログインが必要です。',
    back: 'スライドに戻る',
  },
  en: {
    title: 'Mute this author',
    heading: (handle: Handle) => `Mute @${handle}?`,
    effect:
      'This author’s slides will disappear from your lists, but you can still open them by URL. You can unmute them in settings.',
    signIn: 'Sign in to mute this author.',
    back: 'Back to the slides',
  },
})

export const muteTitle = (lang: Lang) => text[lang].title

export function muteFormBody(handle: Handle, slide: string, lang: Lang) {
  const t = text[lang]
  return (
    <RelationshipForm
      heading={t.heading(handle)}
      effect={t.effect}
      action={routeOf('POST /mutes')}
      handle={handle}
      back={slide}
      submit={t.title}
      backLabel={t.back}
    />
  )
}

export function muteSignInBody(slide: string, lang: Lang) {
  const t = text[lang]
  return (
    <RelationshipSignIn
      layout="narrow"
      heading={t.title}
      explanation={t.signIn}
      back={slide}
      signIn={accountTitles(lang).signInLink}
      backLabel={t.back}
    />
  )
}
