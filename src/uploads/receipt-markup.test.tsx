/** @jsxImportSource hono/jsx */
import { parseDocument, DomUtils } from 'htmlparser2'
import { describe, expect, it } from 'vitest'
import { UploadReceipt } from '../../components/UploadReceipt'
import { UploadReceipt as BuiltReceipt } from '@/components/UploadReceipt'
import { receiptText } from './receipt-text'

describe.each(['ja', 'en'] as const)('initial receipt form in %s', (lang) => {
  it('keeps credentials out of native form submission in both the source and built markup', () => {
    const deployment = 'example-deployment'
    for (const Component of [UploadReceipt, BuiltReceipt]) {
      const root = parseDocument(
        (<Component lang={lang} deployment={deployment} />).toString(),
      )
      const form = DomUtils.getElementsByTagName('form', root)[0]!
      const fields = DomUtils.getElementsByTagName('input', form)
      expect(fields.map((field) => field.attribs.id)).toEqual([
        'deployment',
        'credential',
      ])
      expect(fields.every((field) => !field.attribs.name)).toBe(true)
      expect(fields[0]!.attribs.value).toBe(deployment)
      expect(fields[1]!.attribs.type).toBe('password')
      expect(
        DomUtils.textContent(DomUtils.getElementById('result', root)!),
      ).toContain(receiptText[lang].prompt)
      const frame = DomUtils.getElementsByTagName('iframe', root)[0]!
      expect(frame.attribs.sandbox).toBe('allow-scripts')
      expect(frame.attribs).toHaveProperty('hidden')
      expect(frame.attribs).not.toHaveProperty('srcdoc')
    }
  })
})
