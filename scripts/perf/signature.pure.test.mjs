import { expect, it } from 'vitest'
import {
  checkVisit,
  compareSignatures,
  signatureOf,
  visitShape,
} from './signature.mjs'

const url = 'https://example.org/slides/'
const html =
  '<title>Slides</title><h1>Intro</h1><h2>Demo</h2><a href="/">Home</a><img src="demo.png">'
const baseline = signatureOf({ status: 200, html, url })

const records = [
  { name: 'viewer-page', status: 200 },
  { name: 'slide-page', status: 200 },
  { name: 'slide-file', status: 200 },
  { name: 'slide-file', status: 200 },
]

it('PERF-AC6: Given repeated requests, When summarizing a visit, Then counts are ordered by name regardless of status', () => {
  const visit = visitShape([...records, { name: 'slide-file', status: null }])
  expect(Object.entries(visit)).toEqual([
    ['slide-file', 3],
    ['slide-page', 1],
    ['viewer-page', 1],
  ])
})

it('PERF-AC6: Given no requests, When summarizing a visit, Then the shape is empty', () => {
  expect(visitShape([])).toEqual({})
})

it('PERF-AC6: Given the same request counts, When request order changes, Then the signatures match', () => {
  expect(
    compareSignatures(
      { ...baseline, visit: visitShape(records) },
      { ...baseline, visit: visitShape([...records].reverse()) },
    ),
  ).toEqual({ ok: true })
})

it('PERF-AC6: Given identical responses, When only a request count changes, Then only the visit differs', () => {
  expect(
    compareSignatures(
      { ...baseline, visit: { 'slide-file': 29 } },
      { ...baseline, visit: { 'slide-file': 28 } },
    ),
  ).toEqual({
    ok: false,
    differences: ['visit: {"slide-file":29} -> {"slide-file":28}'],
  })
})

it('PERF-AC6: Given identical HTML, When neither signature includes a visit, Then they match', () => {
  expect(
    compareSignatures(baseline, signatureOf({ status: 200, html, url })),
  ).toEqual({ ok: true })
})

it('PERF-AC6: Given identical viewer HTML, When the iframe and slide files disappear, Then the visit difference is reported', () => {
  const complete = {
    ...baseline,
    visit: { 'slide-file': 29, 'slide-page': 1, 'viewer-page': 1 },
  }
  const missing = { ...baseline, visit: { 'viewer-page': 1 } }
  expect(compareSignatures(complete, missing)).toEqual({
    ok: false,
    differences: [
      'visit: {"slide-file":29,"slide-page":1,"viewer-page":1} -> {"viewer-page":1}',
    ],
  })
})

it('PERF-AC6: Given identical HTML, When the status changes, Then the status difference is reported', () => {
  expect(
    compareSignatures(baseline, signatureOf({ status: 404, html, url })),
  ).toEqual({
    ok: false,
    differences: ['status: 200 -> 404'],
  })
})

it('PERF-AC6: Given a complete page, When the title, a heading, a link and a resource disappear, Then each loss is reported', () => {
  const actual = signatureOf({ status: 200, html: '<h1>Intro</h1>', url })
  expect(actual.title).toBeNull()
  expect(compareSignatures(baseline, actual)).toEqual({
    ok: false,
    differences: [
      'title: "Slides" -> null',
      'headings: ["Intro","Demo"] -> ["Intro"]',
      'links: 1 -> 0',
      'resources: 1 -> 0',
    ],
  })
})

it('PERF-AC6: Given multiline tags and text, When signing the page, Then the first title is trimmed and heading whitespace collapses', () => {
  const page =
    '<title lang="en">\n First  title </title><title>Next</title>' +
    '<H2\n class="intro"> Intro \n <em>text</em> </H2><h1>End</h1>' +
    '<a data-href="/skip"></a><a title=" href=x"></a><A\n HREF = "/"></A>' +
    '<img src="demo.png"><img src="/slides/demo.png#copy">'
  expect(signatureOf({ status: 200, html: page, url })).toEqual({
    status: 200,
    title: 'First  title',
    headings: ['Intro text', 'End'],
    links: 1,
    resources: 1,
  })
})

it('PERF-AC6: Given six h1 elements, When signing the page, Then only the first five are kept', () => {
  const page = '<h1>1</h1><h1>2</h1><h1>3</h1><h1>4</h1><h1>5</h1><h1>6</h1>'
  expect(signatureOf({ status: 200, html: page, url }).headings).toEqual([
    '1',
    '2',
    '3',
    '4',
    '5',
  ])
})

it('PERF-AC6: Given non-string HTML, When signing the page, Then a TypeError is thrown', () => {
  expect(() => signatureOf({ status: 200, html: null, url })).toThrow(TypeError)
})

it('PERF-AC6: Given only 200 responses, When checking the visit, Then it passes', () => {
  expect(
    checkVisit([
      { name: 'page', status: 200 },
      { name: 'image', status: 200 },
    ]),
  ).toEqual({ ok: true })
})

it('PERF-AC6: Given a 200, a 404 and a null status, When checking the visit, Then both failures are listed in order', () => {
  expect(
    checkVisit([
      { name: 'page', status: 200 },
      { name: 'image', status: 404 },
      { name: 'script', status: null },
    ]),
  ).toEqual({
    ok: false,
    differences: ['image: 404', 'script: null'],
  })
})

it('PERF-AC6: Given a null status, When checking the visit, Then the failed request invalidates it', () => {
  expect(checkVisit([{ name: 'page', status: null }])).toEqual({
    ok: false,
    differences: ['page: null'],
  })
})

it('PERF-AC6: Given no requests, When checking the visit, Then it fails', () => {
  expect(checkVisit([])).toEqual({ ok: false, differences: ['no requests'] })
})
