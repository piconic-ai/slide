import { expect, test } from 'vitest'
import { FooterLanguageChoice } from './FooterLanguageChoice'

test('Given the current language first, When rendered, Then its name is marked current without a separator', () => {
  expect(
    String(
      <FooterLanguageChoice
        lang="ja"
        name="日本語"
        current={true}
        href=""
        first={true}
      />,
    ),
  ).toBe('<strong lang="ja" aria-current="true">日本語</strong>')
})

test('Given another language second, When rendered, Then its separated link escapes the URL and name', () => {
  expect(
    String(
      <FooterLanguageChoice
        lang="en"
        name={'<English>'}
        current={false}
        href={'/?a=&b="x"'}
        first={false}
      />,
    ),
  ).toBe(
    ' / <a href="/?a=&amp;b=&quot;x&quot;" lang="en" hreflang="en">&lt;English&gt;</a>',
  )
})
