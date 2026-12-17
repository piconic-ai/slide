import { expect, test } from 'vitest'
import { articleFrameWindow, type Box } from './article-frame-window'

function box(
  slot: number,
  top: number,
  bottom: number,
  phase: Box['phase'] = 'idle',
): Box {
  return { slot, top, bottom, phase }
}

const a = box(0, 20, 40)
const b = box(1, -30, -10)
const c = box(2, 105, 130)
const loading = (item: Box): Box => ({ ...item, phase: 'loading' })
const empty = { remove: [], start: [], queued: [] }

test.each([
  ['three idle boxes', [a, b, c], [0, 2], [1], []],
  [
    'both limits and one pixel beyond',
    [box(0, -120, -100), box(1, 200, 220), box(2, 201, 221)],
    [0, 1],
    [],
    [],
  ],
  [
    'B entering view during two loads',
    [loading(a), box(1, 40, 50), loading(c), box(3, 110, 120)],
    [],
    [1, 3],
    [],
  ],
  [
    'A loaded and C loading',
    [box(0, 20, 40, 'loaded'), b, loading(c)],
    [1],
    [],
    [],
  ],
  [
    'queued B and loading C leaving',
    [
      loading(a),
      box(1, -140, -110),
      box(2, 201, 230, 'loading'),
      box(3, 105, 115),
    ],
    [3],
    [],
    [2],
  ],
  [
    'a failed load and an expired load',
    [box(0, 20, 40, 'failed'), box(1, -30, -10, 'failed'), c],
    [2],
    [],
    [],
  ],
] as const)(
  'F50-AC211: Given %s, When planning at height 100, Then starts, queue and removals reflect current capacity',
  (_, boxes, start, queued, remove) => {
    expect(articleFrameWindow(boxes, 100)).toEqual({ start, queued, remove })
  },
)

test('F50-AC211: Given no boxes, When measuring, Then nothing changes', () => {
  expect(articleFrameWindow([], 100)).toEqual(empty)
})

test.each([0, -1, NaN, Infinity])(
  'F50-AC211: Given viewport height %s, When measuring, Then no work starts or stops',
  (height) => {
    expect(articleFrameWindow([a, loading(c)], height)).toEqual(empty)
  },
)

test('F50-AC211: Given invalid bounds, When measuring, Then unmeasured loads keep capacity and invalid boxes never start', () => {
  const boxes = [
    box(3, NaN, 20),
    box(4, 0, Infinity),
    box(5, 4, 4),
    box(6, 5, 4),
    box(7, 0, 0, 'loading'),
    a,
    b,
  ]
  expect(articleFrameWindow(boxes, 100)).toEqual({
    remove: [],
    start: [0],
    queued: [1],
  })
})

test('F26-AC118 F50-AC211: Given repeated pages touching the viewport, When distances tie, Then visible boxes precede both copies in DOM order', () => {
  const copies = [box(8, -10, 0), box(2, 100, 120)].map((item) => ({
    ...item,
    page: 3,
  }))
  expect(articleFrameWindow([...copies, a], 100)).toEqual({
    remove: [],
    start: [0, 8],
    queued: [2],
  })
})

test('F50-AC211: Given distant loaded and failed slots, When measuring, Then both visits end', () => {
  expect(
    articleFrameWindow(
      [box(0, 201, 210, 'loaded'), box(1, -120, -101, 'failed')],
      100,
    ),
  ).toEqual({ ...empty, remove: [0, 1] })
})
