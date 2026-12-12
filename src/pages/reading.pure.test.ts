import { describe, expect, it } from 'vitest'
import { READING_SOURCE } from './reading'

// The text the page script holds, run with plain values.
const {
  textHash,
  pageSignature,
  totalForAddress,
  sectionTotal,
  totalOfColumns,
  reportableTotal,
  pageIn,
  requestedIn,
  numberOf,
  pageOfSlide,
  slideOfPage,
  slidevPageIn,
  slidevPathOf,
  slidevTotal,
  suraidoPageIn,
  suraidoHashOf,
  suraidoTotal,
} = new Function(
  `${READING_SOURCE}; return { textHash, pageSignature, totalForAddress, sectionTotal, totalOfColumns, reportableTotal, numberOf, pageIn, requestedIn, pageOfSlide, slideOfPage, slidevPageIn, slidevPathOf, slidevTotal, suraidoPageIn, suraidoHashOf, suraidoTotal }`,
)() as {
  textHash: (text: string) => string
  pageSignature: (
    text: unknown,
    visibleCount: unknown,
    media?: unknown,
  ) => string | null
  totalForAddress: (
    search: string,
    countPages: () => number | null,
  ) => number | null
  sectionTotal: (page: number, visible: readonly boolean[]) => number | null
  totalOfColumns: (columns: number[]) => number | null
  reportableTotal: (page: number, count: number | null) => number | null
  suraidoTotal: (page: number, text: string) => number | null
  suraidoPageIn: (hash: string) => number | null
  suraidoHashOf: (page: number) => string
  slidevPageIn: (pathname: string, hash: string) => number | null
  slidevPathOf: (page: number) => string
  slidevTotal: (
    page: number,
    label: string | null,
    numbers: readonly (string | null)[],
  ) => number | null
  numberOf: (text: string) => number | null
  pageIn: (search: string, hash: string) => number | null
  requestedIn: (hash: string) => number | null
  pageOfSlide: (columns: number[], h: number, v: number) => number | null
  slideOfPage: (
    columns: number[],
    page: number,
  ) => { h: number; v: number } | null
}

it('F49-AC49: Given a string, When hashed repeatedly, Then only a change in its content changes the hash', () => {
  expect(textHash('red')).toBe(textHash('red'))
  expect(textHash('red')).not.toBe(textHash('rod'))
  expect(textHash('')).toBe((0x811c9dc5).toString(36))
})

it('F49-AC49: Given two 600-character strings, When only the middle character differs, Then their hashes differ', () => {
  const prefix = 'a'.repeat(300)
  const suffix = 'b'.repeat(299)
  expect(textHash(prefix + 'x' + suffix)).not.toBe(
    textHash(prefix + 'y' + suffix),
  )
})

it('F49-AC49: Given a known page, When signed, Then its original signature is preserved', () => {
  expect(pageSignature('hello', 1)).toBe('m3bicr:1')
})

it('F49-AC49: Given identical words, When signed repeatedly with varying whitespace, Then the signature stays equal and omits the words', () => {
  const signature = pageSignature('private words', 2)
  expect(signature).toMatch(/^[a-z0-9]+:2$/)
  expect(signature).not.toContain('private')
  expect(pageSignature('private words', 2)).toBe(signature)
  expect(pageSignature('  private\n   words\t', 2)).toBe(signature)
})

it('F49-AC49: Given a page, When its text or visible count changes, Then its signature changes', () => {
  const signature = pageSignature('first', 1)
  expect(pageSignature('second', 1)).not.toBe(signature)
  expect(pageSignature('first', 2)).not.toBe(signature)
})

it('F49-AC49: Given image-only pages, When signed, Then the signature distinguishes the images and their order without exposing their URLs', () => {
  const first = '/first.svg'
  const second = '/second.svg'
  const signature = pageSignature('', 1, [first])
  expect(signature).toMatch(/^[a-z0-9]+:1$/)
  expect(signature).not.toContain(first)
  expect(pageSignature('', 1, [first])).toBe(signature)
  expect(pageSignature('', 1, [second])).not.toBe(signature)
  expect(pageSignature('', 2, [first, second])).not.toBe(
    pageSignature('', 2, [second, first]),
  )
  expect(pageSignature('', 1, [])).toBe(pageSignature('', 1))
})

it('F49-AC49: Given invalid media, When signed, Then the result is null', () => {
  expect(pageSignature('', 1, 'first.svg')).toBeNull()
  expect(pageSignature('', 1, ['first.svg', 2])).toBeNull()
})

it('F49-AC49: Given empty or blank text, When signed, Then the empty hash and count are returned', () => {
  const empty = (0x811c9dc5).toString(36) + ':0'
  expect(pageSignature('', 0)).toBe(empty)
  expect(pageSignature(' \n ', 0)).toBe(empty)
})

it.each([
  [null, 0],
  ['', -1],
  ['', 1.5],
  ['', NaN],
])(
  'F49-AC49: Given text %j and invalid input in the pair with count %s, When signed, Then the result is null',
  (text, count) => expect(pageSignature(text, count)).toBeNull(),
)

describe('pageIn: the page of a slide that gives no sign of its tool', () => {
  it.each([
    ['#3', 3],
    ['#1', 1],
    ['#9999', 9999],
    ['', 1],
    ['#', 1],
  ])(
    'F03-AC195: Given the fragment %j, When it is read, Then the page is %j',
    (hash, page) => {
      expect(pageIn('', hash)).toBe(page)
    },
  )

  it.each([
    '#0',
    '#10000',
    '#03',
    '#-1',
    '#1.5',
    '#/3',
    '#intro',
    '#2.1',
    '#3 ',
  ])(
    'F03-AC195: Given the fragment %j that is no page number, When it is read, Then nothing is told',
    (hash) => {
      expect(pageIn('', hash)).toBeNull()
    },
  )

  it.each([
    ['?slide=5', '#3', 5],
    ['?slide=5', '', 5],
    ['?a=1&slide=2', '#3', 2],
  ])(
    'F03-AC195: Given the query %j and the fragment %j, When it is read, Then the query is the page: %j',
    (search, hash, page) => {
      expect(pageIn(search, hash)).toBe(page)
    },
  )

  it.each(['?slide=', '?slide=abc', '?slide=0', '?slide=1.5', '?slide=-1'])(
    'F03-AC195: Given the query %j that is no page number, When it is read, Then nothing is told, even with a page in the fragment',
    (search) => {
      expect(pageIn(search, '#3')).toBeNull()
    },
  )
})

describe('requestedIn: the page a reader was sent to', () => {
  it.each([
    ['#3', 3],
    ['', null],
    ['#', null],
    ['#/3', null],
    ['#0', null],
    ['#intro', null],
  ])(
    'Given the fragment %j, When it is read, Then the request is %j',
    (hash, page) => {
      expect(requestedIn(hash)).toBe(page)
    },
  )
})

describe('numberOf', () => {
  it.each(['', ' 3', '3\n', '٣', '３', '0003'])(
    'Given %j, When it is read, Then it is not a page number',
    (text) => {
      expect(numberOf(text)).toBeNull()
    },
  )
})

describe('pageOfSlide and slideOfPage: reveal.js slides in reading order', () => {
  const five = [1, 1, 1, 1, 1]

  it.each([0, 1, 2, 3, 4])(
    'Given five columns of one slide, When column %i is on show, Then its page is one more, and it opens from that page',
    (h) => {
      expect(pageOfSlide(five, h, 0)).toBe(h + 1)
      expect(slideOfPage(five, h + 1)).toEqual({ h, v: 0 })
    },
  )

  it.each([
    ['a column past the end', 5, 0],
    ['a negative column', -1, 0],
    ['a slide below a column of one', 2, 1],
    ['a negative row', 2, -1],
    ['a fraction', 1.5, 0],
    ['no number', Number.NaN, 0],
    ['undefined', undefined as unknown as number, 0],
  ])('Given %s, When its page is asked, Then there is none', (_, h, v) => {
    expect(pageOfSlide(five, h, v)).toBeNull()
  })

  it.each([
    ['past the last page', 6, { h: 4, v: 0 }],
    ['far past the last page', 9999, { h: 4, v: 0 }],
  ])(
    'Given a page %s, When it is opened, Then the last slide is the one',
    (_, page, slide) => {
      expect(slideOfPage(five, page)).toEqual(slide)
    },
  )

  it('Given a deck with no slide, When a page is asked, Then there is none', () => {
    expect(slideOfPage([], 1)).toBeNull()
    expect(pageOfSlide([], 0, 0)).toBeNull()
  })
})

describe('pageOfSlide and slideOfPage: slides one above the other', () => {
  // Column 1 holds one slide, column 2 three, column 3 one.
  const columns = [1, 3, 1]

  it.each([
    [0, 0, 1],
    [1, 0, 2],
    [1, 1, 3],
    [1, 2, 4],
    [2, 0, 5],
  ])(
    'F03-AC199: Given columns of 1, 3 and 1 slides, When slide %i/%i is on show, Then its page is %i, and that page opens it',
    (h, v, page) => {
      expect(pageOfSlide(columns, h, v)).toBe(page)
      expect(slideOfPage(columns, page)).toEqual({ h, v })
    },
  )

  it('F03-AC201: Given the bottom of the column, When the page of the next column is asked, Then the numbers do not skip', () => {
    expect(pageOfSlide(columns, 1, 2)).toBe(4)
    expect(pageOfSlide(columns, 2, 0)).toBe(5)
  })

  it('Given every place of a deck, When pages are taken in order, Then each page is used once and opens its own place', () => {
    const shape = [2, 1, 3, 1]
    const pages: number[] = []
    for (const [h, below] of shape.entries())
      for (let v = 0; v < below; v++) pages.push(pageOfSlide(shape, h, v)!)
    expect(pages).toEqual([1, 2, 3, 4, 5, 6, 7])
    for (const page of pages)
      expect(
        pageOfSlide(
          shape,
          slideOfPage(shape, page)!.h,
          slideOfPage(shape, page)!.v,
        ),
      ).toBe(page)
  })
})

describe('slidevPageIn and slidevPathOf: Slidev keeps the page in the path', () => {
  it.each([
    ['/', '', 1],
    ['/1', '', 1],
    ['/3', '', 3],
    ['/3/', '', 3],
    ['/9999', '', 9999],
  ])(
    'F03-AC191: Given the path %j, When it is read, Then the page is %j',
    (pathname, hash, page) => {
      expect(slidevPageIn(pathname, hash)).toBe(page)
    },
  )

  it.each([
    ['/0', ''],
    ['/10000', ''],
    ['/03', ''],
    ['/presenter/3', ''],
    ['/overview', ''],
    ['/entry', ''],
    ['/3/extra', ''],
    ['/index.html', ''],
    ['/', '#/3'],
    ['/', '#/'],
  ])(
    'Given the path %j and the fragment %j, When it is read, Then no page is told (other routes, hash mode)',
    (pathname, hash) => {
      expect(slidevPageIn(pathname, hash)).toBeNull()
    },
  )

  it('F03-AC191: Given a page asked for, When its path is made, Then it is the path Slidev reads', () => {
    expect(slidevPathOf(3)).toBe('/3')
  })
})

it.each([
  [['1', '2', '3', '4', '5'], 5],
  [['10', '2', '10', '1'], 10],
  [[], null],
  [[null, '', 'x', '0', '10000', '1e3', ' 5'], null],
  [[null, '9999', '10000', '4', 'x'], 9999],
] as const)(
  'F49-AC38: Given Slidev page attributes %j, When read vertically, Then the total is %s',
  (numbers, total) => {
    expect(slidevTotal(1, null, numbers)).toBe(total)
  },
)

it.each([
  [1, ' 1 / 5', []],
  [3, '3 / 5', []],
  [1, '1/5', []],
  [1, '1 / 5', ['1', '2']],
  [1, '1 / 3', ['5']],
] as const)(
  'F49-AC38: Given page %i, label %j and page attributes %j, When read vertically, Then the total is 5',
  (page, label, numbers) => {
    expect(slidevTotal(page, label, numbers)).toBe(5)
  },
)

it.each(['x', '1 / 0', '1 / 10000', '1 / 1e3', '', 'a 1 / 5 b', '1 / 5 / 6'])(
  'F49-AC38: Given invalid label %j, When read vertically, Then only page attributes determine the total',
  (label) => {
    expect(slidevTotal(1, label, ['2'])).toBe(2)
    expect(slidevTotal(1, label, [])).toBeNull()
  },
)

it('F49-AC38: Given a label for page 1, When reading page 3, Then only page attributes determine the total', () => {
  expect(slidevTotal(3, '1 / 100', ['1', '2', '3', '4', '5'])).toBe(5)
  expect(slidevTotal(3, '1 / 100', [])).toBeNull()
})

it('F49-AC38: Given body text normally excluded by script.ts, When supplied as a matching label, Then the total is 100', () => {
  expect(slidevTotal(1, '1 / 100', ['1', '2', '3', '4', '5'])).toBe(100)
})

describe('suraidoPageIn and suraidoHashOf: suraido.js counts from 0 in the fragment', () => {
  it.each([
    ['#0', 1],
    ['#2', 3],
    ['#3', 4],
    ['#9998', 9999],
  ])(
    'F03-AC184, F03-AC185, F03-AC186: Given the fragment %j, When it is read, Then the page is %j',
    (hash, page) => {
      expect(suraidoPageIn(hash)).toBe(page)
    },
  )

  it.each([
    '',
    '#',
    '#9999',
    '#10000',
    '#02',
    '#-1',
    '#1.5',
    '#2.1',
    '#intro',
    '#/2',
    '#2 ',
  ])(
    'Given the fragment %j (a name, a step, or no page), When it is read, Then nothing is told',
    (hash) => {
      expect(suraidoPageIn(hash)).toBeNull()
    },
  )

  it.each([1, 3, 4, 9999])(
    'F03-AC184: Given page %i, When its fragment is made, Then reading it gives the page back',
    (page) => {
      expect(suraidoPageIn(suraidoHashOf(page))).toBe(page)
    },
  )
})

it('Given stacked reveal.js slides, When counted, Then the last numbered slide equals the total', () => {
  const columns = [1, 3, 1]
  expect(totalOfColumns(columns)).toBe(5)
  expect(totalOfColumns(columns)).toBe(pageOfSlide(columns, 2, 0))
  expect(totalOfColumns([])).toBeNull()
})

it.each([
  [1, 1, 1],
  [3, 5, 5],
  [3, 2, null],
  [1, 0, null],
  [1, null, null],
  [1, 1.5, null],
] as const)(
  'Given page %s and count %s, When reporting, Then the total is %s',
  (page, count, total) => {
    expect(reportableTotal(page, count)).toBe(total)
  },
)

it.each([
  ['3 / 5', 5],
  ['2 / 5', null],
  ['3 / 2', null],
  ['3 / 5 steps', null],
  ['', null],
] as const)(
  'Given suraido page 3 and pager %j, When read, Then the total is %s',
  (text, total) => {
    expect(suraidoTotal(3, text)).toBe(total)
  },
)

it.each([
  [1, [true, false, false], 3],
  [2, [false, true, false], 3],
  [3, [false, false, true], 3],
  [3, [true, true, true], null],
  [3, [false, true, false], null],
  [1, [true], null],
  [1, [false, false], null],
] as const)(
  'Given page %i and section visibility %j, When counted, Then the total is %s',
  (page, visible, total) => {
    expect(sectionTotal(page, visible)).toBe(total)
  },
)

it.each(['?slide=', '?slide=2'])(
  'Given the query %j, When a total is requested, Then no pages are counted',
  (search) => {
    expect(
      totalForAddress(search, () => {
        throw new Error('Unexpected page count')
      }),
    ).toBeNull()
  },
)

it('Given an unrelated query, When three pages are counted, Then the total is three', () => {
  expect(totalForAddress('?lang=ja', () => 3)).toBe(3)
})
