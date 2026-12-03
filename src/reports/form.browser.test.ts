import { chromium } from 'playwright'
import { expect, test } from 'vitest'
import { reportFormBody } from './pages'

test('Given an invalid report with an initial blank line, When the form returns, Then the browser preserves the whole note and the selected reason without JavaScript', async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ javaScriptEnabled: false })
    const note = '\n \n'
    const form = reportFormBody(
      {
        talkId: 1,
        title: 'A talk',
        url: 'https://example.test/talk',
        reason: 'other',
        note,
        error: 'note_required',
      },
      'en',
    )
    await page.setContent(await form.toString())
    expect(
      await page.getByRole('radio', { name: 'Other', exact: true }).isChecked(),
    ).toBe(true)
    expect(await page.getByRole('textbox').inputValue()).toBe(note)
  } finally {
    await browser.close()
  }
})
