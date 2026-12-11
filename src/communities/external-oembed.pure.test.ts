import { expect, test } from 'vitest'
import {
  frameSource,
  headerEndpoints,
  htmlEndpoints,
  xmlFrameSource,
  publicAddress,
  publicEmbedUrl,
} from './external-oembed'

const page = 'https://talks.example/2026/one'
const type = 'application/json+oembed'

test('F46-AC30: Given a slide with relative JSON discovery, When its HTML is parsed, Then the link resolves against its base and inert markup is ignored', () => {
  const link = (href: string, mime = type) =>
    `<link rel="alternate" type="${mime}" href="${href}">`
  const html =
    '<head>' +
    '<!--' +
    link('/ignored') +
    '--><template>' +
    link('/ignored') +
    '</template><script>' +
    JSON.stringify(link('/ignored')) +
    '</script>' +
    link('/xml', 'text/xml+oembed') +
    link('show?x=1&amp;y=2') +
    '<base href="../api/"></head>'
  expect(htmlEndpoints(html, page).json).toBe(
    'https://talks.example/api/show?x=1&y=2',
  )
  expect(htmlEndpoints('<body>' + link('/ignored'), page).json).toBeUndefined()
})

test('F46-AC30: Given multiple HTTP Link values, When their parameters include quoted separators, Then only the JSON alternative for this document is used', () => {
  expect(
    headerEndpoints(
      `<unrelated>; rel="preload"; title="a, b", <../api/one?x=a,b>; type="${type}"; rel="alternate"`,
      page,
    ).json,
  ).toBe('https://talks.example/api/one?x=a,b')
  expect(
    headerEndpoints(
      `</else>; rel=alternate; type="${type}"; anchor="/other"`,
      page,
    ).json,
  ).toBeUndefined()
})

test('F46-AC30: Given oEmbed JSON, When reading rich or video output, Then only the iframe source is extracted', () => {
  const html =
    '<template><iframe src="/ignored"></iframe></template><iframe srcdoc="intro" src="/ignored"></iframe><iframe src="../player?x=1&amp;y=2" allowfullscreen></iframe>'
  for (const type of ['rich', 'video'])
    expect(frameSource({ type, html }, page)).toBe(
      'https://talks.example/player?x=1&y=2',
    )
  for (const value of [
    null,
    [],
    { type: 'photo', html },
    { type: 'rich' },
    { type: 'rich', html: '<blockquote>talk</blockquote>' },
  ])
    expect(frameSource(value, page)).toBeNull()
})

test('F46-AC30: Given a candidate, When choosing a frame or fetch destination, Then it must be an external HTTPS hostname on the standard port', () => {
  const accept = (raw: string) =>
    publicEmbedUrl(raw, ['https://slide.example', 'https://content.example'])
  expect(accept(page)?.href).toBe(page)
  for (const raw of [
    'http://talks.example/',
    'https://name@talks.example/',
    'https://127.0.0.1/',
    'https://[::1]/',
    'https://library.local/',
    'https://localhost/',
    'https://talks.example:1234/',
    'https://slide.example./',
    'https://admin.slide.example/',
    'https://deck.content.example/',
  ])
    expect(accept(raw)).toBeNull()
  for (const ip of ['127.0.0.1', '10.0.0.1', 'fe80::1', '::1', 'invalid'])
    expect(publicAddress(ip)).toBe(false)
  expect(publicAddress('1.1.1.1')).toBe(true)
  expect(publicAddress('2606:4700:4700::1111')).toBe(true)
})

test('F47-AC60: Given the operator host among the service origins, When a URL on it, a subdomain or a trailing-dot spelling is a candidate, Then it is refused', () => {
  const own = [
    'https://slide.example',
    'https://content.example',
    'https://admin.operator.example',
  ]
  expect(publicEmbedUrl(page, own)?.href).toBe(page)
  for (const raw of [
    'https://admin.operator.example/',
    'https://ADMIN.operator.example./queue',
    'https://x.admin.operator.example/',
    'http://admin.operator.example/',
  ])
    expect(publicEmbedUrl(raw, own, true)).toBeNull()
  // A sibling of the operator host is someone else's.
  expect(publicEmbedUrl('https://operator.example/', own)?.href).toBe(
    'https://operator.example/',
  )
})

test('F47-AC60: Given no service origin or one that cannot be read, When a candidate is checked, Then nothing is accepted', () => {
  expect(publicEmbedUrl(page, [])).toBeNull()
  expect(
    publicEmbedUrl(page, ['https://slide.example', 'not a url']),
  ).toBeNull()
})

test('F46-AC30: Given an XML oEmbed response, When the provider encodes HTML as text or CDATA, Then only a rich/video iframe source is used', () => {
  for (const value of [
    '&lt;iframe src="/frame"&gt;&lt;/iframe&gt;',
    '<![CDATA[<iframe src="/frame"></iframe>]]>',
  ]) {
    expect(
      xmlFrameSource(
        `<?xml version="1.0"?><oembed><type>video</type><html>${value}</html></oembed>`,
        page,
      ),
    ).toBe('https://talks.example/frame')
  }
  expect(
    xmlFrameSource('<other><type>rich</type><html/></other>', page),
  ).toBeNull()
  expect(
    xmlFrameSource(
      '<oembed><type>rich</type><html><iframe src="/no"/></html></oembed>',
      page,
    ),
  ).toBeNull()
  expect(
    xmlFrameSource(
      '<oembed><type>photo</type><html><![CDATA[<iframe src="/no"></iframe>]]></html></oembed>',
      page,
    ),
  ).toBeNull()
  expect(
    xmlFrameSource(
      '<!DOCTYPE oembed><oembed><type>rich</type><html><![CDATA[<iframe src="/no"></iframe>]]></html></oembed>',
      page,
    ),
  ).toBeNull()
})
