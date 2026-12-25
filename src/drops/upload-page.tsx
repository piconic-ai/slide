/** @jsxImportSource hono/jsx */
import type { Context } from 'hono'
import { DropZone } from '@/components/DropZone'
import { PAGE_POLICY } from '../decks/pages'
import { messages } from '../site/i18n'
import { langOf } from '../site/lang'
import { servicePage } from '../site/service-page'

const text = messages({
  ja: {
    title: 'スライドをアップロード',
    drop: 'ここにファイルをドラッグ&ドロップ',
  },
  en: { title: 'Upload your slides', drop: 'Drag & drop your file here' },
})

export const UPLOAD_PAGE_POLICY = PAGE_POLICY.replace(
  "style-src 'unsafe-inline'",
  "style-src 'self'",
)

/** Where a slide is put, signed in or not (F22-AC55, F22-AC56). */
export const uploadPage = (c: Context) => {
  const lang = langOf(c)
  const t = text[lang]
  return servicePage(
    c,
    t.title,
    <>
      <h1>{t.title}</h1>
      <DropZone lang={lang} placement="upload" title={t.drop} />
    </>,
    'wide',
    { upload: 'none' },
  )
}
