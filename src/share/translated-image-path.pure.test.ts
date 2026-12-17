import { expect, test } from 'vitest'
import { translatedImagePath } from './translated-image'

const id = '42345678-1234-4123-8123-123456789abc'
const cover = `/covers/${id}.jpg`

test.each([
  `/covers/${id}.JPG`,
  `${cover}/`,
  `/${cover}`,
  ` ${cover}`,
  `${cover} `,
  `/covers/%34${id.slice(1)}.jpg`,
])(
  'F50-AC238: Given source %j, When a cover is parsed, Then no translated path is produced',
  (src) => {
    for (const language of ['ja', 'en'] as const)
      expect(translatedImagePath(src, language)).toBeNull()
  },
)
