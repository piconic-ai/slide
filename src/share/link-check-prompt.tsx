/** @jsxImportSource hono/jsx */
import { LinkCheckPrompt } from '@/components/LinkCheckPrompt'
import { messages, type Lang } from '../site/i18n'

const text = messages({
  ja: {
    title: 'このリンクを開きますか',
    open: '開く',
    cancel: 'キャンセル',
  },
  en: {
    title: 'Open this link?',
    open: 'Open',
    cancel: 'Cancel',
  },
})

export function linkCheckPrompt(lang: Lang) {
  const t = text[lang]
  return (
    <LinkCheckPrompt
      __instanceId="LinkCheckPrompt_page"
      title={t.title}
      openLabel={t.open}
      cancelLabel={t.cancel}
    />
  )
}
