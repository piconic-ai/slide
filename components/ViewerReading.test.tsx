import { expect, test } from 'vitest'
import { ViewerReading } from '@/components/ViewerReading'
import { withoutBfMarks } from '../src/site/test-bf-marks'

test('F49-AC3 F49-AC17: Given a new viewer, When rendered, Then the reading screen is hidden with a title, back button and empty pages', () => {
  const html = withoutBfMarks(
    String(
      ViewerReading({
        label: '縦読み',
        backLabel: 'ビューアーに戻る',
        title: 'Talk',
        pageTitle: '{n} ページ目',
      }),
    ),
  )
  expect(html).toMatch(/<div[^>]*class="reading-screen"[^>]*hidden/)
  expect(html).toContain('aria-label="ビューアーに戻る"')
  expect(html).toMatch(/class="reading-title"[^>]*>Talk</)
  expect(html).toContain('data-reading-pages')
  expect(html).not.toContain('<iframe')
})
