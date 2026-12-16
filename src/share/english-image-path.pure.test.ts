import { expect, test } from 'vitest'
import { englishImagePath } from './english-image'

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
  'F50-AC165: Given source %j, When a cover is parsed, Then no English path is produced',
  (src) => {
    expect(englishImagePath(src)).toBeNull()
  },
)
