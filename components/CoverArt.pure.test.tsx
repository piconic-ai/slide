import { expect, test } from 'vitest'
import { CoverArt } from './CoverArt'

test('F30-AC23: Given pattern and image covers, When rendered, Then the HTML preserves their markup', () => {
  expect(
    String(
      <CoverArt
        cover={{ kind: 'pattern', color: 'red', seed: 7 }}
        label={'Kanagawa.pm のカバー画像'}
      />,
    ),
  ).toBe(
    '<div class="cover-pattern" role="img" aria-label="Kanagawa.pm のカバー画像"><span class="tone-red-light"></span><span class="tone-red-light"></span><span class="tone-red-dark"></span><span class="tone-red-dark"></span><span class="tone-red"></span><span class="tone-red"></span><span class="tone-red"></span><span class="tone-red-light"></span><span class="tone-red"></span><span class="tone-red-dark"></span><span class="tone-red-light"></span><span class="tone-red-light"></span><span class="tone-red-dark"></span><span class="tone-red"></span><span class="tone-red-light"></span><span class="tone-red"></span><span class="tone-red-light"></span><span class="tone-red"></span><span class="tone-red-light"></span><span class="tone-red-dark"></span><span class="tone-red-light"></span><span class="tone-red-dark"></span><span class="tone-red-light"></span><span class="tone-red-light"></span><span class="tone-red-light"></span><span class="tone-red-light"></span><span class="tone-red"></span><span class="tone-red-dark"></span><span class="tone-red-light"></span><span class="tone-red-dark"></span><span class="tone-red"></span><span class="tone-red"></span></div>',
  )
  expect(
    String(
      <CoverArt cover={{ kind: 'image', url: '/a?b=&<"' }} label={'<&"'} />,
    ),
  ).toBe(
    '<img class="cover-image" src="/a?b=&amp;&lt;&quot;" alt="&lt;&amp;&quot;" referrerpolicy="no-referrer"/>',
  )
})
