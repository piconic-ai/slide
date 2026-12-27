/** @jsxImportSource hono/jsx */
import { expect, test } from 'vitest'
import { CoverArt } from '@/components/CoverArt'
import { COVER_SQUARES } from '../site/cover-pattern'
import { withoutBfMarks } from '../site/test-bf-marks'

test('Given both forms of community art, When rendered, Then their HTML is recorded', () => {
  expect(
    withoutBfMarks(
      String(
        <CoverArt
          cover={{ kind: 'pattern', color: 'red', seed: 7 }}
          label={'Kanagawa.pm のカバー画像'}
        />,
      ),
    ),
  ).toBe(
    '<div class="cover-pattern" role="img" aria-label="Kanagawa.pm のカバー画像"><span class="tone-red-light"></span><span class="tone-red-light"></span><span class="tone-red-dark"></span><span class="tone-red-dark"></span><span class="tone-red"></span><span class="tone-red"></span><span class="tone-red"></span><span class="tone-red-light"></span><span class="tone-red"></span><span class="tone-red-dark"></span><span class="tone-red-light"></span><span class="tone-red-light"></span><span class="tone-red-dark"></span><span class="tone-red"></span><span class="tone-red-light"></span><span class="tone-red"></span><span class="tone-red-light"></span><span class="tone-red"></span><span class="tone-red-light"></span><span class="tone-red-dark"></span><span class="tone-red-light"></span><span class="tone-red-dark"></span><span class="tone-red-light"></span><span class="tone-red-light"></span><span class="tone-red-light"></span><span class="tone-red-light"></span><span class="tone-red"></span><span class="tone-red-dark"></span><span class="tone-red-light"></span><span class="tone-red-dark"></span><span class="tone-red"></span><span class="tone-red"></span></div>',
  )
  expect(
    withoutBfMarks(
      String(
        <CoverArt cover={{ kind: 'image', url: '/a?b=&<"' }} label={'<&"'} />,
      ),
    ),
  ).toBe(
    '<img class="cover-image" src="/a?b=&amp;&lt;&quot;" alt="&lt;&amp;&quot;" referrerpolicy="no-referrer"/>',
  )
})

test('F30-AC23: Given a label with HTML, When the pattern is drawn, Then it is one image with the label escaped and squares hidden from readers', () => {
  const pattern = withoutBfMarks(
    String(
      <CoverArt
        cover={{ kind: 'pattern', color: 'navy', seed: 1 }}
        label={'<b>x</b> のカバー画像'}
      />,
    ),
  )
  expect(pattern).toContain('role="img"')
  expect(pattern).toContain('aria-label="&lt;b&gt;x&lt;/b&gt; のカバー画像"')
  expect(pattern.match(/<span/g)).toHaveLength(COVER_SQUARES)
})

test('F30-AC23: Given a cover of each kind, When it is drawn, Then the pattern is the named pattern and the uploaded one is an image named the same, sent without a referrer', () => {
  const label = 'Kanagawa.pm のカバー画像'
  const pattern = withoutBfMarks(
    String(
      <CoverArt
        cover={{ kind: 'pattern', color: 'red', seed: 7 }}
        label={label}
      />,
    ),
  )
  expect(pattern).toBe(
    '<div class="cover-pattern" role="img" aria-label="Kanagawa.pm のカバー画像"><span class="tone-red-light"></span><span class="tone-red-light"></span><span class="tone-red-dark"></span><span class="tone-red-dark"></span><span class="tone-red"></span><span class="tone-red"></span><span class="tone-red"></span><span class="tone-red-light"></span><span class="tone-red"></span><span class="tone-red-dark"></span><span class="tone-red-light"></span><span class="tone-red-light"></span><span class="tone-red-dark"></span><span class="tone-red"></span><span class="tone-red-light"></span><span class="tone-red"></span><span class="tone-red-light"></span><span class="tone-red"></span><span class="tone-red-light"></span><span class="tone-red-dark"></span><span class="tone-red-light"></span><span class="tone-red-dark"></span><span class="tone-red-light"></span><span class="tone-red-light"></span><span class="tone-red-light"></span><span class="tone-red-light"></span><span class="tone-red"></span><span class="tone-red-dark"></span><span class="tone-red-light"></span><span class="tone-red-dark"></span><span class="tone-red"></span><span class="tone-red"></span></div>',
  )
  const image = withoutBfMarks(
    String(
      <CoverArt
        cover={{ kind: 'image', url: '/communities/7/cover?v=1&x=<y>' }}
        label={label}
      />,
    ),
  )
  expect(image).toMatch(/^<img\s/)
  expect(image).toContain('class="cover-image"')
  expect(image).toContain('src="/communities/7/cover?v=1&amp;x=&lt;y&gt;"')
  expect(image).toContain(`alt="${label}"`)
  expect(image).toContain('referrerpolicy="no-referrer"')
})
