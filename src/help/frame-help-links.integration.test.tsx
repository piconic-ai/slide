/** @jsxImportSource hono/jsx */
import { expect, test } from 'vitest'
import { FrameHelpLink } from '@/components/FrameHelpLink'
import { FrameHelpMark } from '@/components/FrameHelpMark'
import { withoutBfMarks } from '../site/test-bf-marks'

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
    'drop-limit',
    'ja',
    '<p class="field-note"><a class="help-link" href="/help/slides/limits">上限についてくわしく(ヘルプ)</a></p>',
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
  [
    'drop-limit',
    'en',
    '<p class="field-note"><a class="help-link" href="/help/slides/limits">More about the limits (help)</a></p>',
  ],
] as const)(
  'F36-AC41: Given place %s in %s, When rendered, Then the HTML preserves the link markup',
  (place, lang, expected) => {
    expect(
      withoutBfMarks(String(<FrameHelpLink place={place} lang={lang} />)),
    ).toBe(expected)
  },
)

test.each([
  [
    'deck-slide',
    'ja',
    '<a class="help-mark" href="/help/slides" aria-label="スライドについてのヘルプ" title="スライドについてのヘルプ"><span aria-hidden="true">?</span></a>',
  ],
  [
    'deck-links',
    'ja',
    '<a class="help-mark" href="/help/articles/related-links" aria-label="関連リンクについてのヘルプ" title="関連リンクについてのヘルプ"><span aria-hidden="true">?</span></a>',
  ],
  [
    'deck-slide',
    'en',
    '<a class="help-mark" href="/help/slides" aria-label="Help on slides" title="Help on slides"><span aria-hidden="true">?</span></a>',
  ],
  [
    'deck-links',
    'en',
    '<a class="help-mark" href="/help/articles/related-links" aria-label="Help on related links" title="Help on related links"><span aria-hidden="true">?</span></a>',
  ],
] as const)(
  'F36-AC50: Given mark %s in %s, When rendered, Then the HTML preserves the link markup',
  (mark, lang, expected) => {
    expect(
      withoutBfMarks(String(<FrameHelpMark mark={mark} lang={lang} />)),
    ).toBe(expected)
  },
)

test.each([
  [
    '',
    'ja',
    '<p> <p class="field-note"><a class="help-link" href="/help/slides/limits">上限についてくわしく(ヘルプ)</a></p></p>',
  ],
  [
    'A & <"B">',
    'ja',
    '<p>A &amp; &lt;&quot;B&quot;&gt; <p class="field-note"><a class="help-link" href="/help/slides/limits">上限についてくわしく(ヘルプ)</a></p></p>',
  ],
  [
    '',
    'en',
    '<p> <p class="field-note"><a class="help-link" href="/help/slides/limits">More about the limits (help)</a></p></p>',
  ],
  [
    'A & <"B">',
    'en',
    '<p>A &amp; &lt;&quot;B&quot;&gt; <p class="field-note"><a class="help-link" href="/help/slides/limits">More about the limits (help)</a></p></p>',
  ],
] as const)(
  'F36-AC41: Given prefix %s in %s, When rendered, Then the HTML preserves the preceding text and space',
  (prefix, lang, expected) => {
    expect(
      withoutBfMarks(
        String(
          <p>
            {prefix} <FrameHelpLink place="drop-limit" lang={lang} />
          </p>,
        ),
      ),
    ).toBe(expected)
  },
)
