import { expect, test } from 'vitest'
import { openGraphImage } from './external-oembed'

const document = 'https://slides.example/talk/index.html'

test.each([
  [
    '<meta property="og:image" content="cover.png">',
    'https://slides.example/talk/cover.png',
  ],
  [
    '<meta property="og:image" content="a&amp;b.jpg"><base href="/images/">',
    'https://slides.example/images/a&b.jpg',
  ],
  [
    '<template><meta property="og:image" content="hidden.png"></template>',
    null,
  ],
  ['<body><meta property="og:image" content="late.jpg">', null],
  ['<meta property="og:image" content="http://images.example/cover">', null],
  ['', null],
])(
  'Given a registered document head %s, its cover resolves to %s',
  (html, expected) => {
    expect(openGraphImage(html, document)).toBe(expected)
  },
)
