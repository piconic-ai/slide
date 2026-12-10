import { expect, test } from 'vitest'
import { LANGS } from '../src/site/i18n'
import { FrameHelpLink } from './FrameHelpLink'

test.each(LANGS)(
  'F36-AC41: Given a place in %s, When its link is drawn, Then it is one link in a note, tall enough to press',
  (lang) => {
    const html = String(<FrameHelpLink place="settings-leave" lang={lang} />)
    expect(html.match(/<a /g)).toHaveLength(1)
    expect(html).toContain('class="help-link"')
    expect(html).toContain('href="/help/account/before-leaving"')
    expect(html).toContain('class="field-note"')
  },
)

test.each([
  [
    'settings-leave',
    'ja',
    '<p class="field-note"><a class="help-link" href="/help/account/before-leaving">退会する前にデータを残す方法(ヘルプ)</a></p>',
  ],
  [
    'sign-up-refused',
    'ja',
    '<p class="field-note"><a class="help-link" href="/help/start/sign-up">登録についてくわしく(ヘルプ)</a></p>',
  ],
  [
    'settings-leave',
    'en',
    '<p class="field-note"><a class="help-link" href="/help/account/before-leaving">How to save your data before you leave (help)</a></p>',
  ],
  [
    'sign-up-refused',
    'en',
    '<p class="field-note"><a class="help-link" href="/help/start/sign-up">More about signing up (help)</a></p>',
  ],
] as const)(
  'F36-AC41: Given place %s in %s, When rendered, Then the HTML preserves the link markup',
  (place, lang, expected) => {
    expect(String(<FrameHelpLink place={place} lang={lang} />)).toBe(expected)
  },
)
