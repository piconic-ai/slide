import { expect, test } from 'vitest'
import { imageDistance, nextImages } from './translated-image'

const fetchAt = (url: string, distance: number | null) =>
  ({ kind: 'fetch', url, distance }) as const
const visible = fetchAt('/en/a', 0)
const above = fetchAt('/en/b', imageDistance(-40, -30, 100))
const below = fetchAt('/en/c', imageDistance(110, 120, 100))
const duplicate = fetchAt('/en/a', 5)
const japanese = fetchAt('/ja/a', 0)
const far = fetchAt('/en/d', null)
const decode = { ...visible, kind: 'decode', id: 1 } as const
const second = { ...decode, id: 2 }

test.each([
  [[], 0, []],
  [[far], 0, []],
  [[above, below, visible], 0, [visible, below]],
  [[duplicate, above, visible], 0, [visible, above]],
  [[above, below], 0, [below, above]],
  [[japanese, visible], 0, [japanese, visible]],
  [[second, decode], 0, [second, decode]],
  [[above, below, visible], 1, [visible]],
  [[below, above], 2, []],
  [[below, above], 3, []],
] as const)(
  'F50-AC255: Given candidates %j, When %i slots are busy, Then only the nearest distinct operations start in stable order',
  (items, active, expected) => {
    expect(nextImages(Object.freeze([...items]), active)).toEqual(expected)
  },
)
