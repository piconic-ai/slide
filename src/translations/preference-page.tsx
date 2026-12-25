/** @jsxImportSource hono/jsx */
import { PreferenceSwitch } from '@/components/PreferenceSwitch'
import { routeOf } from '@/zero/shared'
import { messages, type Lang } from '../site/i18n'

const text = messages({
  ja: {
    heading: '自動翻訳',
    description:
      '公開スライドの各ページ、題名、説明、公開した記事を、読む人の言語に自動で訳します。止めると、縦読みや一覧を含め、あなたのすべてのスライドで新しい訳を作らず、すでにある訳も表示しません。',
    label: '自分のスライドを自動翻訳する',
    failed: '変更を保存できませんでした。もう一度お試しください。',
  },
  en: {
    heading: 'Automatic translation',
    description:
      'We automatically translate the pages, titles and descriptions of your public slides and your published articles into each reader’s language. If you stop automatic translation, we won’t create or show translations for any of your slides, including in vertical reading and lists.',
    label: 'Translate my slides automatically',
    failed: 'Could not save this setting. Try again.',
  },
})

export function translationPreference(allowed: boolean, lang: Lang) {
  const t = text[lang]
  return (
    <section class="panel" id="translation">
      <h2>{t.heading}</h2>
      <p>{t.description}</p>
      <PreferenceSwitch
        id="allow-translation"
        label={t.label}
        action={routeOf('POST /settings/translation')}
        name="allowed"
        initial={allowed}
        failed={t.failed}
      />
    </section>
  )
}
