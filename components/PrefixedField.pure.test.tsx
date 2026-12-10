/** @jsxImportSource hono/jsx */
import { expect, test } from 'vitest'
import { PrefixedField } from './PrefixedField'
test.each([
  [
    '@',
    '<div class="prefixed-field"><span aria-hidden="true">@</span><input name="handle"/></div>',
  ],
  [
    '',
    '<div class="prefixed-field"><span aria-hidden="true"></span><input name="handle"/></div>',
  ],
  [
    'a&b<c',
    '<div class="prefixed-field"><span aria-hidden="true">a&amp;b&lt;c</span><input name="handle"/></div>',
  ],
] as const)(
  'Given prefix %s, When rendered, Then the prefix precedes the input',
  (prefix, expected) => {
    expect(
      String(
        <PrefixedField prefix={prefix}>
          <input name="handle" />
        </PrefixedField>,
      ),
    ).toBe(expected)
  },
)
