import { expect, test } from 'vitest'
import { activityPath, KINDS, parseActivityQuery } from './query'

test.each([
  [{}, { kind: 'all', words: '', days: 10 }],
  [{ kind: 'notes' }, { kind: 'notes', words: '', days: 10 }],
  // There was one for the notes with a marker.
  [{ kind: 'marked' }, { kind: 'all', words: '', days: 10 }],
  [{ kind: 'colour' }, { kind: 'all', words: '', days: 10 }],
  [{ q: '  夜の 猫 ' }, { kind: 'all', words: '夜の 猫', days: 10 }],
  [{ q: '😀'.repeat(101) }, { words: '😀'.repeat(100) }],
  [{ days: '20' }, { days: 20 }],
  [{ days: '11' }, { days: 20 }],
  [{ days: '0' }, { days: 10 }],
  [{ days: '-20' }, { days: 10 }],
  [{ days: '1e3' }, { days: 10 }],
  [{ days: '9999' }, { days: 1000 }],
  [{ days: '99999' }, { days: 10 }],
])(
  'F54-AC20, F54-AC12: Given the address says %j, When it is read, Then the page is asked for %j',
  (raw, query) => expect(parseActivityQuery(raw)).toMatchObject(query),
)

test('F54-AC12: Given any query, When it is written into an address and read again, Then it is the same, and the first page has the plain address', () => {
  for (const kind of KINDS)
    for (const words of ['', 'a&b=c #1', '猫'])
      for (const days of [10, 30, 1000]) {
        const path = activityPath({ kind, words, days })
        const { pathname, searchParams } = new URL(
          path,
          'https://slide.example',
        )
        expect(pathname).toBe('/my/activity')
        expect(parseActivityQuery(Object.fromEntries(searchParams))).toEqual({
          kind,
          words,
          days,
        })
      }
  expect(activityPath(parseActivityQuery({}))).toBe('/my/activity')
})
