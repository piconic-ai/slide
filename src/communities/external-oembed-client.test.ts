import { expect, test, vi } from 'vitest'
import { resolve4, resolve6 } from 'node:dns/promises'
vi.mock('node:dns/promises', () => ({ resolve4: vi.fn(), resolve6: vi.fn() }))
import {
  discoverExternalCover,
  readExternalImage,
  discoverExternalPage,
  discoverFrameRefusal,
  discoverExternalPlayer,
} from './external-oembed-client'

const publicOrigin = 'https://slide.example'
const contentOrigin = 'https://content.example'
const operatorOrigin = 'https://admin.operator.example'
const own = [publicOrigin, contentOrigin, operatorOrigin]
const page = 'https://talks.example/deck/'
const endpoint = 'https://talks.example/deck/info.json'
const player = 'https://players.example/view'
const html = (source: string, headers: Record<string, string> = {}) =>
  new Response(source, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', ...headers },
  })
const json = () =>
  Response.json({
    version: '1.0',
    type: 'rich',
    html: `<iframe src="${player}"></iframe>`,
  })
const addresses = async () => ['1.1.1.1']
const discovery = (
  fetch: (req: Request) => Promise<Response>,
  lookup: (hostname: string) => Promise<string[]> = addresses,
) =>
  discoverExternalPlayer(page, own, {
    fetch,
    addresses: lookup,
  })
const link =
  '<link rel="alternate" type="application/json+oembed" href="info.json">'
const redirect = (to: string) =>
  new Response(null, { status: 302, headers: { Location: to } })

test('F46-AC30: Given an external HTML slide with a discoverable player, When reading after a redirect, Then only its page and JSON are requested and the frame URL is returned', async () => {
  const requests: string[] = []
  const result = await discovery(async (request) => {
    requests.push(request.url)
    expect(request.redirect).toBe('manual')
    expect([...request.headers.keys()]).toEqual(['accept'])
    if (request.url === page) return redirect('/new/deck/')
    if (request.url.endsWith('/new/deck/'))
      return html(link + ' '.repeat(140000))
    return json()
  })
  expect(result).toEqual({
    sourceUrl: 'https://talks.example/new/deck/',
    playerUrl: player,
  })
  expect(requests).toEqual([
    page,
    'https://talks.example/new/deck/',
    'https://talks.example/new/deck/info.json',
  ])
})

test('F46-AC30: Given an HTTP Link header, When the reader opens a slide, Then the advertised endpoint works without markup in its body', async () => {
  const send = vi.fn(async (req: Request) =>
    req.url === page
      ? html('', {
          Link: '<info.json>; rel=alternate; type="application/json+oembed"',
        })
      : json(),
  )
  expect(await discovery(send)).toEqual({ sourceUrl: page, playerUrl: player })
  expect(send.mock.calls.map(([request]) => request.url)).toEqual([
    page,
    endpoint,
  ])
})

test('F46-AC30: Given a missing or unsuitable response, When resolving the player, Then discovery falls back', async () => {
  for (const response of [
    new Response('not found', { status: 404 }),
    new Response(new Uint8Array([42])),
    html('<title>No player</title>'),
  ]) {
    expect(await discovery(async () => response)).toEqual({
      sourceUrl: page,
      playerUrl: null,
    })
  }
  for (const response of [
    new Response('not json'),
    Response.json({ type: 'link' }),
    new Response(' '.repeat(70000)),
    Response.json({
      type: 'rich',
      html: '<iframe src="https://slide.example"></iframe>',
    }),
  ]) {
    expect(
      await discovery(async (req) =>
        req.url === page ? html(link) : response,
      ),
    ).toEqual({ sourceUrl: page, playerUrl: null })
  }
})

test('F46-AC30: Given an extensionless PDF or other explicitly non-HTML response, When resolving a viewer, Then neither the file nor a player is framed', async () => {
  for (const type of [
    'application/pdf',
    'image/png',
    'text/plain; charset=utf-8',
  ]) {
    expect(
      await discovery(
        async () =>
          new Response(new Uint8Array(), { headers: { 'Content-Type': type } }),
      ),
    ).toEqual({ sourceUrl: null, playerUrl: null })
  }
})

test('F46-AC30: Given nonpublic DNS, a service redirect or excessive redirects, When fetching, Then lookup stops before the refused request', async () => {
  const send = vi.fn(async () => html(''))
  expect(await discovery(send, async () => [])).toEqual({
    sourceUrl: page,
    playerUrl: null,
  })
  expect(await discovery(send, async () => ['1.1.1.1', '127.0.0.1'])).toEqual({
    sourceUrl: null,
    playerUrl: null,
  })
  expect(send).not.toHaveBeenCalled()
  const local = vi.fn(async () => redirect('https://content.example/private'))
  expect(await discovery(local)).toEqual({ sourceUrl: null, playerUrl: null })
  expect(local).toHaveBeenCalledTimes(1)
  const moving = vi.fn(async () => redirect('/next'))
  expect(await discovery(moving)).toEqual({ sourceUrl: page, playerUrl: null })
  expect(moving).toHaveBeenCalledTimes(4)
})

test('F46-AC30: Given a stalled provider, When the time budget expires, Then its request is aborted and the reader gets a fallback', async () => {
  vi.useFakeTimers()
  try {
    const pending = vi.fn(
      (request: Request) =>
        new Promise<Response>((_, reject) =>
          request.signal.addEventListener('abort', () =>
            reject(new Error('aborted')),
          ),
        ),
    )
    const result = discovery(pending)
    await vi.advanceTimersByTimeAsync(4000)
    expect(await result).toEqual({ sourceUrl: page, playerUrl: null })
    expect(pending.mock.calls[0][0].signal.aborted).toBe(true)
  } finally {
    vi.useRealTimers()
  }
})

test('F46-AC30: Given an XML-only provider, When its HTML or HTTP header advertises an endpoint, Then the iframe in the XML response can be opened', async () => {
  const xmlHeader = '<info.xml>; rel=alternate; type="text/xml+oembed"'
  for (const pageResponse of [
    html('<link rel="alternate" type="text/xml+oembed" href="info.xml">'),
    html('', { Link: xmlHeader }),
  ]) {
    const send = vi.fn(async (req: Request) =>
      req.url === page
        ? pageResponse
        : new Response(
            `<oembed><type>rich</type><html><![CDATA[<iframe src="${player}"></iframe>]]></html></oembed>`,
            { headers: { 'Content-Type': 'text/xml' } },
          ),
    )
    expect(await discovery(send)).toEqual({
      sourceUrl: page,
      playerUrl: player,
    })
    expect(send.mock.calls.map(([request]) => request.url)).toEqual([
      page,
      'https://talks.example/deck/info.xml',
    ])
  }
  const send = vi.fn(async (req: Request) =>
    req.url === page ? html(link, { Link: xmlHeader }) : json(),
  )
  expect(await discovery(send)).toEqual({ sourceUrl: page, playerUrl: player })
  expect(send.mock.calls.map(([request]) => request.url)).toEqual([
    page,
    endpoint,
  ])
})

test('F46-AC30: Given a public host with records in only one family, When the Worker resolves the default transport, Then it can discover the player and other DNS failures stop the request', async () => {
  vi.mocked(resolve4).mockResolvedValue(['1.1.1.1'])
  vi.mocked(resolve6).mockRejectedValue(
    Object.assign(new Error('No AAAA records'), { code: 'ENOTFOUND' }),
  )
  const send = vi.fn(async (req: Request) =>
    req.url === page ? html(link) : json(),
  )
  vi.stubGlobal('fetch', send)
  try {
    expect(await discoverExternalPlayer(page, own)).toEqual({
      sourceUrl: page,
      playerUrl: player,
    })
    expect(send).toHaveBeenCalledTimes(2)
    vi.mocked(resolve4).mockRejectedValue(new Error('Network unavailable'))
    expect(await discoverExternalPlayer(page, own)).toEqual({
      sourceUrl: page,
      playerUrl: null,
    })
    expect(send).toHaveBeenCalledTimes(2)
  } finally {
    vi.unstubAllGlobals()
  }
})

test.each([
  ['https://published.example/talk/', '#/7'],
  ['https://published.example/talk/#/first', '#/first'],
  ['https://published.example/talk/#', '#'],
])(
  'F46-AC30: Given a published deck redirect to %s, When the provider has no player, Then its final public source keeps the redirect fragment %s',
  async (location, fragment) => {
    const send = vi.fn(async (request: Request) =>
      request.url === page
        ? redirect(location)
        : html('<title>No player</title>'),
    )
    const result = await discoverExternalPlayer(page + '#/7', own, {
      fetch: send,
      addresses,
    })
    expect(send.mock.calls.map(([request]) => request.url)).toEqual([
      page,
      'https://published.example/talk/',
    ])
    expect(result).toEqual({
      sourceUrl: 'https://published.example/talk/' + fragment,
      playerUrl: null,
    })
  },
)

test('F46-AC30: Given a public source that redirected, When its advertised endpoint fails or times out, Then the simple viewer still gets the final source URL', async () => {
  vi.useFakeTimers()
  try {
    const final = 'https://published.example/deck/'
    for (const stalled of [false, true]) {
      const pending = discovery(async (req) => {
        if (req.url === page) return redirect(final)
        if (req.url === final) return html(link)
        return stalled
          ? new Promise<Response>(() => {})
          : new Response(null, { status: 500 })
      })
      await vi.advanceTimersByTimeAsync(4000)
      expect(await pending).toEqual({ sourceUrl: final, playerUrl: null })
    }
  } finally {
    vi.useRealTimers()
  }
})

test('F46-AC30: Given a restricted destination, When resolving a redirect, Then the source is withheld only when the slide itself led there', async () => {
  const refused = { sourceUrl: null, playerUrl: null }
  const send = vi.fn(async () => redirect('https://lan.example/'))
  expect(
    await discovery(send, async (host) =>
      host === 'lan.example' ? ['10.0.0.1'] : ['1.1.1.1'],
    ),
  ).toEqual(refused)
  expect(send).toHaveBeenCalledTimes(1)
  expect(
    await discoverExternalPlayer('https://localhost/private', own, {
      addresses,
      fetch: send,
    }),
  ).toEqual(refused)
  expect(send).toHaveBeenCalledTimes(1)
  const open = { sourceUrl: page, playerUrl: null }
  const privateEndpoint = async (req: Request) =>
    req.url === page ? html(link) : redirect('https://content.example/oembed')
  expect(await discovery(privateEndpoint)).toEqual(open)
  expect(
    await discovery(
      async (req) => (req.url === page ? html(link) : json()),
      async (host) => (host === 'players.example' ? ['10.0.0.1'] : ['1.1.1.1']),
    ),
  ).toEqual(open)
})

const xmlLink = '<link rel="alternate" type="text/xml+oembed" href="info.xml">'
const jsonHeader = '<info.json>; rel=alternate; type="application/json+oembed"'
const xmlHeader = '<info.xml>; rel=alternate; type="text/xml+oembed"'
const xml = () =>
  new Response(
    `<oembed><type>rich</type><html><![CDATA[<iframe src="${player}"></iframe>]]></html></oembed>`,
  )

test.each([
  [jsonHeader, xmlLink],
  [xmlHeader, link],
  [jsonHeader + ', ' + xmlHeader, ''],
  [jsonHeader + ', ' + xmlHeader, link + xmlLink],
  ['', link + xmlLink],
])(
  'F46-AC30: Given JSON and XML advertised by header %s and markup %s, When JSON does not yield a player, Then XML is tried without requesting the source again',
  async (header, markup) => {
    for (const invalid of [
      () => new Response(null, { status: 503 }),
      () => new Response('not JSON'),
      () => Response.json({ type: 'link' }),
    ]) {
      const send = vi.fn(async (request: Request) => {
        if (request.url === page) return html(markup, { Link: header })
        if (request.url === endpoint) return invalid()
        return xml()
      })
      expect(await discovery(send)).toEqual({
        sourceUrl: page,
        playerUrl: player,
      })
      expect(send.mock.calls.map(([req]) => req.url)).toEqual([
        page,
        endpoint,
        page + 'info.xml',
      ])
    }
  },
)

test('F46-AC30: Given both discovery formats, When their redirected endpoints exceed the shared redirect limit, Then XML does not restart the budget', async () => {
  const requests: string[] = []
  const result = await discovery(async (req) => {
    requests.push(req.url)
    if (req.url === page) return html(link + xmlLink)
    if (req.url === endpoint) return redirect('json-step')
    if (req.url === page + 'json-step') return redirect('broken')
    if (req.url === page + 'broken') return new Response('broken')
    if (req.url === page + 'info.xml') return redirect('xml-step')
    if (req.url === page + 'xml-step') return redirect('excess')
    return xml()
  })
  expect(result).toEqual({ sourceUrl: page, playerUrl: null })
  expect(requests.at(-1)).toBe(page + 'xml-step')
})

test('F46-AC30: Given a slow JSON failure, When XML cannot finish within the remaining time, Then both attempts share the original deadline', async () => {
  vi.useFakeTimers()
  try {
    const send = vi.fn(async (req: Request) => {
      if (req.url === page) return html(link + xmlLink)
      await new Promise((resolve) => setTimeout(resolve, 2500))
      return req.url === endpoint ? new Response('invalid') : xml()
    })
    const result = discovery(send)
    await vi.advanceTimersByTimeAsync(4000)
    expect(await result).toEqual({ sourceUrl: page, playerUrl: null })
    expect(send.mock.calls.map(([req]) => req.url)).toEqual([
      page,
      endpoint,
      page + 'info.xml',
    ])
  } finally {
    vi.useRealTimers()
  }
})

test('F46-AC30: Given an explicitly non-HTML response, When its source is refused, Then the unread stream is cancelled', async () => {
  const cancel = vi.fn()
  const response = new Response(new ReadableStream({ cancel }), {
    headers: { 'Content-Type': 'application/pdf' },
  })
  expect(await discovery(async () => response)).toEqual({
    sourceUrl: null,
    playerUrl: null,
  })
  expect(cancel).toHaveBeenCalledOnce()
})

const revealDeck =
  '<div class="reveal"><div class="slides"><section>First</section></div></div>'

test('F46-AC30: Given a Reveal deck at a bare source URL, When oEmbed is missing or fails, Then the viewer keeps the detected format', async () => {
  for (const links of ['', link]) {
    expect(
      await discovery(async (req) =>
        req.url === page
          ? html(links + revealDeck)
          : new Response(null, { status: 503 }),
      ),
    ).toEqual({ sourceUrl: page, sourceFormat: 'reveal', playerUrl: null })
  }
})

test.each([
  [jsonHeader, '', endpoint, json],
  ['', link, endpoint, json],
  [xmlHeader, '', page + 'info.xml', xml],
  ['', xmlLink, page + 'info.xml', xml],
] as const)(
  'F46-AC30: Given a Reveal deck with player advertisement in header %s or markup %s, When discovery succeeds, Then the reader can switch to the detected simple viewer',
  async (header, markup, advertised, response) => {
    const send = vi.fn(async (req: Request) =>
      req.url === page
        ? html(markup + revealDeck, { Link: header })
        : response(),
    )
    expect(await discovery(send)).toEqual({
      sourceUrl: page,
      sourceFormat: 'reveal',
      playerUrl: player,
    })
    expect(send.mock.calls.map(([req]) => req.url)).toEqual([page, advertised])
  },
)

test('F46-AC30: Given a working HTTP player and a stalled source body, When the shared deadline expires, Then the reader can use the verified player', async () => {
  vi.useFakeTimers()
  try {
    const send = vi.fn(async (req: Request) =>
      req.url === page
        ? new Response(new ReadableStream(), {
            headers: { 'Content-Type': 'text/html', Link: jsonHeader },
          })
        : json(),
    )
    const result = discovery(send)
    await vi.advanceTimersByTimeAsync(4000)
    expect(await result).toEqual({ sourceUrl: page, playerUrl: player })
    expect(send.mock.calls.map(([req]) => req.url)).toEqual([page, endpoint])
    expect(send.mock.calls[0][0].signal.aborted).toBe(true)
  } finally {
    vi.useRealTimers()
  }
})

test('F46-AC30: Given Reveal markup and a stalled HTTP player, When the deadline expires, Then the reader can page through the detected source', async () => {
  vi.useFakeTimers()
  try {
    const result = discovery(async (req) =>
      req.url === page
        ? html(revealDeck, { Link: jsonHeader })
        : new Promise<Response>(() => {}),
    )
    await vi.advanceTimersByTimeAsync(4000)
    expect(await result).toEqual({
      sourceUrl: page,
      sourceFormat: 'reveal',
      playerUrl: null,
    })
  } finally {
    vi.useRealTimers()
  }
})

test('F46-AC43: discovery reads the redirected document and returns its cover without downloading the image', async () => {
  const fetch = vi.fn(async (request: Request) =>
    request.url === page
      ? redirect('/new/')
      : html('<meta property="og:image" content="cover.png">'),
  )
  expect(
    await discoverExternalCover(page, own, {
      fetch,
      addresses,
    }),
  ).toBe('https://talks.example/new/cover.png')
  expect(fetch.mock.calls.map(([request]) => request.url)).toEqual([
    page,
    'https://talks.example/new/',
  ])
})

test('F46-AC43: a cover with a non-public destination or a non-HTML document yields no image', async () => {
  const fetch = async () =>
    html('<meta property="og:image" content="https://images.example/cover">')
  const lookup = async (host: string) =>
    host === 'images.example' ? ['127.0.0.1'] : addresses()
  expect(
    await discoverExternalCover(page, own, {
      fetch,
      addresses: lookup,
    }),
  ).toBeNull()
  expect(
    await discoverExternalCover(page, own, {
      fetch: async () => new Response('text'),
      addresses,
    }),
  ).toBeNull()
})

const cover = 'https://images.example/cover.png'
const bytes = Uint8Array.from([1, 2, 3])

test('F44-AC52: Given a public image, When it is read, Then its bytes come, after each redirect is checked', async () => {
  const fetch = vi.fn(async (request: Request) =>
    request.url === cover
      ? Response.redirect('https://cdn.example/cover.png', 302)
      : new Response(bytes),
  )
  const lookup = vi.fn(addresses)

  const read = await readExternalImage(cover, own, { fetch, addresses: lookup })

  expect(read).toEqual(bytes)
  expect(fetch.mock.calls[0]?.[0].headers.get('Accept')).toBe('image/*')
  expect(lookup.mock.calls).toEqual([['images.example'], ['cdn.example']])
})

test.each([
  ['on the service itself', publicOrigin + '/covers/a.jpg'],
  ['at an address', 'https://127.0.0.1/cover.png'],
  ['with no lock', 'http://images.example/cover.png'],
  ['that is none', 'cover.png'],
])(
  'F47-AC60: Given an image %s, When it is to be read, Then nothing is asked for',
  async (_name, address) => {
    const fetch = vi.fn(async () => new Response(bytes))
    expect(
      await readExternalImage(address, own, { fetch, addresses }),
    ).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  },
)

test('F47-AC60: Given a public image that leads to a private address, When it is read, Then the private one is not asked for', async () => {
  const fetch = vi.fn(async () =>
    Response.redirect('https://inside.example/', 302),
  )
  const lookup = async (host: string) =>
    host === 'inside.example' ? ['10.0.0.1'] : addresses()
  expect(
    await readExternalImage(cover, own, { fetch, addresses: lookup }),
  ).toBeNull()
  expect(fetch).toHaveBeenCalledOnce()
})

test.each([
  [
    'says it is over 10 MB',
    () =>
      new Response(bytes, {
        headers: { 'Content-Length': String(10 * 1024 * 1024 + 1) },
      }),
  ],
  [
    'says it is small and is over 10 MB',
    () =>
      new Response(
        new ReadableStream({
          pull: (controller) => controller.enqueue(new Uint8Array(1024 * 1024)),
        }),
        { headers: { 'Content-Length': '3' } },
      ),
  ],
  ['is not found', () => new Response(null, { status: 404 })],
  ['has no body', () => new Response(null)],
])(
  'F44-AC54: Given an image that %s, When it is read, Then there is none',
  async (_name, answer) => {
    expect(
      await readExternalImage(cover, own, {
        fetch: async () => answer(),
        addresses,
      }),
    ).toBeNull()
  },
)

test.each([
  ['never comes', () => new Promise<Response>(() => {})],
  [
    'stops half way',
    async () =>
      new Response(
        new ReadableStream({
          start: (controller) => controller.enqueue(bytes),
        }),
      ),
  ],
])(
  'F44-AC54: Given an image that %s, When its ten seconds are over, Then there is none',
  async (_name, answer) => {
    const deadline = new AbortController()
    const timeout = vi
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(deadline.signal)
    try {
      const fetch = vi.fn(answer)
      const read = readExternalImage(cover, own, { fetch, addresses })
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
      deadline.abort()
      expect(await read).toBeNull()
      expect(timeout).toHaveBeenCalledExactlyOnceWith(10_000)
    } finally {
      timeout.mockRestore()
    }
  },
)

test('F47-AC8: Given a public HTTP slide redirecting to HTTPS, When the final response forbids framing, Then registration learns the blocking header', async () => {
  const fetch = vi.fn(async (request: Request) =>
    request.url.startsWith('http:')
      ? Response.redirect(page, 302)
      : html('deck', { 'X-Frame-Options': 'DENY' }),
  )
  expect(
    await discoverFrameRefusal(
      'http://talks.example/deck/',
      publicOrigin,
      own,
      { fetch, addresses },
    ),
  ).toBe('x-frame-options')
  expect(fetch.mock.calls.map(([request]) => request.url)).toEqual([
    'http://talks.example/deck/',
    page,
  ])
})

test.each([
  'https://speakerdeck.com/person/talk',
  'https://www.docswell.com/s/person/ABC123-talk',
])(
  'F47-AC9: Given player source %s, When registering, Then neither DNS nor HTTP is needed for the frame check',
  async (source) => {
    const fetch = vi.fn()
    const addresses = vi.fn()
    expect(
      await discoverFrameRefusal(source, publicOrigin, own, {
        fetch,
        addresses,
      }),
    ).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
    expect(addresses).not.toHaveBeenCalled()
  },
)

test.each([404, 503])(
  'F47-AC8: Given a source responding with HTTP %i, When registering, Then the error page does not supply a framing policy',
  async (status) => {
    const fetch = async () =>
      new Response(null, { status, headers: { 'X-Frame-Options': 'DENY' } })
    expect(
      await discoverFrameRefusal(page, publicOrigin, own, {
        fetch,
        addresses,
      }),
    ).toBeNull()
  },
)

test('F47-AC8: Given a document redirects repeatedly, When the frame check reaches its redirect limit, Then registration continues without a framing warning', async () => {
  const fetch = vi.fn(async () => Response.redirect(page, 302))
  expect(
    await discoverFrameRefusal(page, publicOrigin, own, {
      fetch,
      addresses,
    }),
  ).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(4)
})

test('F47-AC8: Given a source streams a document of unknown size, When the response headers arrive, Then the frame check cancels the body without consuming it', async () => {
  const pull = vi.fn()
  const cancel = vi.fn()
  const fetch = async () =>
    new Response(new ReadableStream({ pull, cancel }, { highWaterMark: 0 }), {
      headers: { 'Content-Security-Policy': "frame-ancestors 'none'" },
    })
  expect(
    await discoverFrameRefusal(page, publicOrigin, own, {
      fetch,
      addresses,
    }),
  ).toBe('frame-ancestors')
  expect(cancel).toHaveBeenCalledTimes(1)
  expect(pull).not.toHaveBeenCalled()
})

test.each([
  ['cover.jpg', 'https://cdn.example/decks/cover.jpg'],
  ['http://cdn.example/cover.jpg', null],
  ['https://cdn.example/' + 'a'.repeat(4096), null],
])(
  'F47-AC17: Given an HTTP source redirects to a different HTTPS host, When its image is %s, Then the public cover URL is %s',
  async (image, expected) => {
    const fetch = vi.fn(async (request: Request) =>
      request.url.startsWith('http:')
        ? redirect('https://cdn.example/decks/talk')
        : html(`<meta property="og:image" content="${image}">`),
    )
    expect(
      await discoverExternalCover('http://talks.example/talk', own, {
        fetch,
        addresses,
      }),
    ).toBe(expected)
    expect(fetch).toHaveBeenCalledTimes(2)
  },
)

test('F47-AC39: one read of an external page gives its cover, title and description, even when the cover is refused', async () => {
  const fetch = async () =>
    html(`<head><title>Site | Talk</title>
      <meta property="og:title" content="Talk">
      <meta name="description" content="About">
      <meta property="og:image" content="https://images.example/cover"></head>`)
  const lookup = async (host: string) =>
    host === 'images.example' ? ['127.0.0.1'] : addresses()
  expect(
    await discoverExternalPage(page, own, {
      fetch,
      addresses: lookup,
    }),
  ).toEqual({
    image: null,
    title: 'Talk',
    description: 'About',
    descriptions: ['About'],
  })
})

test('F47-AC58: a read of an external page gives every description of its head in full, and none from its body', async () => {
  const long = 'x'.repeat(400) + ' slide-code'
  const fetch = async () =>
    html(`<head><meta property="og:description" content="${long}">
      <meta name="twitter:description" content="Short"></head>
      <body><meta name="description" content="slide-body"></body>`)
  const read = await discoverExternalPage(page, own, {
    fetch,
    addresses,
  })
  expect(read?.descriptions).toEqual([long, 'Short'])
})

test('F47-AC41: an external page that cannot be read gives nothing, so the slide keeps its title', async () => {
  const missing = async () => new Response('gone', { status: 404 })
  const pdf = async () =>
    new Response('%PDF', { headers: { 'Content-Type': 'application/pdf' } })
  for (const fetch of [missing, pdf])
    expect(
      await discoverExternalPage(page, own, {
        fetch,
        addresses,
      }),
    ).toBeNull()
})

test('F47-AC60: Given an external page that redirects or points its cover or player at the operator host, When it is read, Then no request reaches that host', async () => {
  const admin = operatorOrigin + '/queue'
  const send = vi.fn(async (request: Request) =>
    request.url === page
      ? html(`<head><meta property="og:image" content="${admin}">
          <link rel="alternate" type="application/json+oembed" href="${admin}"></head>`)
      : html('unexpected'),
  )
  expect(
    await discoverExternalPage(page, own, { fetch: send, addresses }),
  ).toMatchObject({ image: null })
  expect(
    await discoverExternalPlayer(page, own, { fetch: send, addresses }),
  ).toEqual({ sourceUrl: page, playerUrl: null })
  const redirecting = vi.fn(async (_request: Request) =>
    Response.redirect(admin, 302),
  )
  expect(
    await discoverExternalPage(page, own, { fetch: redirecting, addresses }),
  ).toBeNull()
  const requested = [...send.mock.calls, ...redirecting.mock.calls].map(
    ([request]) => new URL(request.url).hostname,
  )
  expect(requested).not.toContain(new URL(operatorOrigin).hostname)
  expect(redirecting).toHaveBeenCalledTimes(1)
})
