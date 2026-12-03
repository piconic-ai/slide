/** @jsxImportSource hono/jsx */
import type { Context } from 'hono'
import { UploadReceipt } from '@/components/UploadReceipt'
import { servicePage } from '../site/service-page'
import { langOf } from '../site/lang'
import { receiptText } from './receipt-text'

export async function uploadReceiptPage(c: Context, deployment: string) {
  const lang = langOf(c)
  const text = receiptText[lang]
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')
  return c.html(
    await servicePage(
      c,
      text.title,
      <>
        <h1>{text.title}</h1>
        <p>{text.intro}</p>
        <UploadReceipt lang={lang} deployment={deployment} />
      </>,
      'reading',
      { fullNavigation: true },
    ),
  )
}
