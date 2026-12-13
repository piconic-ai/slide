/** @jsxImportSource hono/jsx */
import { TranslationPreference } from '@/components/TranslationPreference'
import { messages, type Lang } from '../site/i18n'

const text = messages({
  ja: {
    heading: '自動翻訳',
    description:
      '読む人の言語に、あなたのスライドを自動で訳して見せます。止めると、あなたのすべてのスライドで、訳を作らず、すでにある訳も出しません。',
    on: '許可している',
    off: '止めている',
    enable: '許可する',
    disable: '止める',
    enableName: '自動翻訳を許可する',
    disableName: '自動翻訳を止める',
    failed: '変更を保存できませんでした。もう一度お試しください。',
  },
  en: {
    heading: 'Automatic translation',
    description:
      'Readers can see your slides automatically translated into their language. If you stop it, none of your slides are translated, and translations already made are not shown.',
    on: 'Allowed',
    off: 'Stopped',
    enable: 'Allow',
    disable: 'Stop',
    enableName: 'Allow automatic translation',
    disableName: 'Stop automatic translation',
    failed: 'Could not save this setting. Try again.',
  },
})

export function translationPreference(allowed: boolean, lang: Lang) {
  const t = text[lang]
  return (
    <section class="panel" id="translation">
      <h2>{t.heading}</h2>
      <p>{t.description}</p>
      <TranslationPreference
        initial={allowed}
        on={t.on}
        off={t.off}
        enable={t.enable}
        disable={t.disable}
        enableName={t.enableName}
        disableName={t.disableName}
        failed={t.failed}
      />
    </section>
  )
}
