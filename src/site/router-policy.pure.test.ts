import { expect, test } from 'vitest'
import {
  entryOfPage,
  isWholePagePath,
  markedEntry,
  movesInFrame,
  pageOfEntry,
  placedEntry,
  placeOfEntry,
  policyCovers,
  regionHasForm,
  type LinkFacts,
} from './router-policy'

const HERE = 'https://slide.example/my/slides/talk'
const link = (over: Partial<LinkFacts>): LinkFacts => ({
  href: 'https://slide.example/help',
  from: HERE,
  router: undefined,
  download: false,
  target: null,
  rel: null,
  ...over,
})

test.each([
  '/help',
  '/@alice',
  '/my/slides/talk',
  '/my/slides',
  '/settings',
  '/',
])(
  'F03-AC233: Given a link to the service page %s, When it is followed, Then the page moves inside the frame',
  (path) => {
    expect(movesInFrame(link({ href: `https://slide.example${path}` }))).toBe(
      true,
    )
  },
)

test.each(['/login', '/login?to=settings', '/welcome', '/auth/logout'])(
  'F03-AC55: Given a sign-in or sign-out link %s, When it is followed, Then it is a whole page load',
  (path) => {
    expect(movesInFrame(link({ href: `https://slide.example${path}` }))).toBe(
      false,
    )
  },
)

test('F03-AC55: Given the account deletion path, When it is followed, Then it is a whole page load', () => {
  expect(
    movesInFrame(link({ href: 'https://slide.example/account/delete' })),
  ).toBe(false)
})

test('F03-AC56: Given a link to another site or to the slides own origin, When it is followed, Then it is a whole page load', () => {
  expect(movesInFrame(link({ href: 'https://github.com/kfly8' }))).toBe(false)
  expect(
    movesInFrame(
      link({ href: 'https://d-abc.slideusercontent.com/index.html' }),
    ),
  ).toBe(false)
})

test.each([
  ['a download', { download: true }],
  ['a new tab', { target: '_blank' }],
  ['an external relation', { rel: 'noopener external' }],
  ['an opt-out', { router: 'false' }],
])(
  'F03-AC69: Given a link that is %s, When it is followed, Then it is a whole page load',
  (_name, over) => {
    expect(movesInFrame(link(over))).toBe(false)
  },
)

test('F03-AC233: Given a link whose target is the same frame, When it is followed, Then it moves inside the frame', () => {
  expect(movesInFrame(link({ target: '_self' }))).toBe(true)
})

test('F03-AC233: Given a link to a place on the same page, When it is followed, Then the browser scrolls to it', () => {
  expect(movesInFrame(link({ href: `${HERE}#notes` }))).toBe(false)
  expect(
    movesInFrame(
      link({ href: 'https://slide.example/help#share', from: HERE }),
    ),
  ).toBe(true)
})

test('F03-AC233: Given the language switch, When it is followed, Then it is a whole page load', () => {
  expect(movesInFrame(link({ href: `${HERE}?lang=en` }))).toBe(false)
})

test('F03-AC233: Given addresses that cannot be read, When they are followed, Then it is a whole page load', () => {
  expect(movesInFrame(link({ href: 'not a url' }))).toBe(false)
  expect(movesInFrame(link({ from: 'nowhere' }))).toBe(false)
})

const AVATAR = "'self'"
const PLAIN = `default-src 'none'; script-src 'self'; connect-src 'self'; img-src ${AVATAR}; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
const FORMS = `default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; img-src ${AVATAR}; form-action 'self'`
const COVERS = `default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; img-src ${AVATAR} 'self' https://*.slideusercontent.example; form-action 'self'`

test('F03-AC73: Given a page that allows no form, When a page with a form is to be moved in, Then it is not; and a page without a form is', () => {
  expect(policyCovers(PLAIN, FORMS, true)).toBe(false)
  expect(policyCovers(PLAIN, FORMS, false)).toBe(true)
  expect(policyCovers(FORMS, PLAIN, true)).toBe(true)
})

test('F03-AC73: Given a page without the wildcard for pictures, When a page with covers is to be moved in, Then it is not', () => {
  expect(policyCovers(FORMS, COVERS, false)).toBe(false)
  expect(policyCovers(COVERS, FORMS, false)).toBe(true)
  expect(
    policyCovers(
      COVERS,
      `${FORMS}; img-src https://d-1.slideusercontent.example`,
      false,
    ),
  ).toBe(true)
})

test('F03-AC73: Given a policy that names nothing for a directive, When a page asking for it is to be moved in, Then default-src decides, and an absent form-action allows every form', () => {
  expect(
    policyCovers(
      "default-src 'none'",
      "default-src 'none'; img-src 'self'",
      false,
    ),
  ).toBe(false)
  expect(
    policyCovers(
      "default-src 'self'",
      "default-src 'none'; img-src 'self'",
      false,
    ),
  ).toBe(true)
  // A tab opened before the service had faces reads the next page whole.
  expect(
    policyCovers(
      "default-src 'none'; style-src 'self'",
      "default-src 'none'; style-src 'self'; font-src 'self'",
      false,
    ),
  ).toBe(false)
  expect(policyCovers("default-src 'self'", "font-src 'self'", false)).toBe(
    true,
  )
  expect(policyCovers("default-src 'none'", "form-action 'self'", true)).toBe(
    true,
  )
  expect(
    policyCovers(
      "default-src 'none'; form-action 'none'",
      "form-action 'none'",
      true,
    ),
  ).toBe(true)
})

test('F03-AC73: Given the markup of a page, When it is asked whether the region holds a form, Then only a form inside the region counts', () => {
  expect(
    regionHasForm('<main bf-region="page"><form action="/x"></form></main>'),
  ).toBe(true)
  expect(
    regionHasForm('<form></form><main bf-region="page"><p></p></main>'),
  ).toBe(false)
  expect(regionHasForm('<p>no region</p>')).toBe(false)
})

test.each([
  '/@owner/talk',
  '/@owner/talk/3',
  '/oauth/authorize',
  '/login',
  '/embed/@a/b',
  '/upload',
  '/uploads/1/files',
  '/view/talks.example/presentation',
])(
  'F03-AC72: Given the path %s, When it is asked, Then it is a whole page, and a link to or from it is a page load',
  (path) => {
    expect(isWholePagePath(path)).toBe(true)
    expect(movesInFrame(link({ href: `https://slide.example${path}` }))).toBe(
      false,
    )
    expect(
      movesInFrame(
        link({
          from: `https://slide.example${path}`,
          href: 'https://slide.example/help',
        }),
      ),
    ).toBe(false)
  },
)

test.each([
  ['/@owner/talk', '/@owner/other'],
  ['/@owner/talk/3', '/@owner/talk/4'],
  ['/@owner/talk', '/@other/talk'],
])(
  'F03-AC72: Given a link from the viewer at %s to the viewer at %s, When it is followed, Then it is a whole page load, so a viewer script runs once per document',
  (from, to) => {
    expect(
      movesInFrame(
        link({
          from: `https://slide.example${from}`,
          href: `https://slide.example${to}`,
        }),
      ),
    ).toBe(false)
  },
)

test.each([
  '/',
  '/@owner',
  '/my/slides',
  '/my/slides/talk',
  '/settings',
  '/help',
  '/notifications',
])(
  'F03-AC233: Given the path %s, When it is asked, Then it is a page of the frame',
  (path) => {
    expect(isWholePagePath(path)).toBe(false)
  },
)

test.each(['/my/slides/talk/article', '/my/slides/talk/article/'])(
  'F26-AC30: Given the article editing page %s, When a link to it or from it is followed, Then it is a whole page load, so the browser can ask about unsaved text',
  (path) => {
    expect(isWholePagePath(path)).toBe(true)
    expect(movesInFrame(link({ href: `https://slide.example${path}` }))).toBe(
      false,
    )
    expect(
      movesInFrame(
        link({
          from: `https://slide.example${path}`,
          href: 'https://slide.example/my/slides/talk',
        }),
      ),
    ).toBe(false)
  },
)

test.each([
  '/my/slides/talk',
  '/my/slides/talk/article/x',
  '/my/slides//article',
])(
  'F26-AC30: Given the path %s, When it is read, Then it is not the article editing page',
  (path) => {
    expect(isWholePagePath(path)).toBe(false)
  },
)

test('F49-AC4 F26-AC114: Given an entry the page on screen marked, When the page rewrites its address or adds entries that carry the state, Then going back to them stays on the page', () => {
  const viewer = markedEntry({ bfRouter: true }, 'p1')
  expect(viewer).toEqual({ bfRouter: true, slidePage: 'p1' })
  expect(entryOfPage(viewer, 'p1')).toBe(true)
  expect(entryOfPage({ ...viewer, reading: 'vertical' }, 'p1')).toBe(true)
})

test('Given an entry of another page, an unmarked entry or a state that is not an object, When the reader goes back to it, Then the router decides', () => {
  for (const state of [
    markedEntry({ bfRouter: true }, 'p0'),
    { bfRouter: true },
    { slidePage: undefined },
    { slidePage: 1 },
    null,
    undefined,
    'p1',
  ])
    expect(entryOfPage(state, 'p1')).toBe(false)
})

test('F03-AC54: Given an entry that a page marked, When the page is read anew there, Then it finds its own mark, and none where nothing was marked', () => {
  const state = { ...markedEntry(null, 'p1'), reading: 'vertical' }
  expect(pageOfEntry(state)).toBe('p1')
  for (const other of [null, undefined, {}, 'p1', { slidePage: 1 }])
    expect(pageOfEntry(other)).toBeUndefined()
})

test('Given a state that is empty or not an object, When it is marked, Then it holds only the mark; a mark already there is replaced', () => {
  for (const state of [null, undefined, 'page', 3])
    expect(markedEntry(state, 'p1')).toEqual({ slidePage: 'p1' })
  expect(markedEntry({ slidePage: 'p0', reading: 'vertical' }, 'p1')).toEqual({
    slidePage: 'p1',
    reading: 'vertical',
  })
})

test('F03-AC54: Given the entry of a page that is left at a place, When the page comes back, Then it finds that place, and the top where none was told', () => {
  const left = placedEntry(markedEntry(null, 'p1'), 1200)
  expect(left).toMatchObject({ slidePage: 'p1' })
  expect(placeOfEntry(left)).toBe(1200)
  expect(placeOfEntry(placedEntry(left, 0))).toBe(0)
  for (const state of [null, undefined, {}, 'p1', markedEntry(null, 'p1')])
    expect(placeOfEntry(state)).toBe(0)
  for (const slidePlace of ['1200', -4, Number.NaN, null])
    expect(placeOfEntry({ slidePlace })).toBe(0)
})
