import { afterEach, expect, test, vi } from 'vitest'
import { COVER, watchTranslatedImages } from './translated-image-client'
import type { TranslationChoice } from './translation-choice'
import {
  READING_TRANSLATION_STATE_EVENT,
  READING_TRANSLATION_SYNC_EVENT,
  TRANSLATED_AROUND_EVENT,
  TRANSLATED_PAGE_EVENT,
  TRANSLATION_ORIGINAL_EVENT,
} from './viewer-translation-events'

const cover = '/covers/12345678-1234-4123-8123-123456789abc.jpg'
const english = cover.replace('/covers/', '/covers/en/')
const flush = () => vi.advanceTimersByTimeAsync(0)

function card(role = 'cover') {
  return {
    src: cover,
    srcset: '',
    hidden: false,
    complete: true,
    naturalWidth: 100,
    top: 0,
    parentElement: { dataset: { loaded: '' } },
    /** The article it stands in, or else the page of a slide. */
    article: null as EventTarget | null,
    viewer: null as EventTarget | null,
    after: vi.fn(),
    matches: (query: string) => role === 'cover' && query === COVER,
    closest: (_query: string): unknown => null,
    getAttribute(name: string) {
      return name === 'src' ? this.src : name === 'srcset' ? this.srcset : null
    },
    setAttribute(name: 'src' | 'srcset', value: string) {
      this[name] = value
    },
    getBoundingClientRect() {
      return { top: this.top, bottom: this.top + 10 }
    },
    contains(node: unknown) {
      return node === this
    },
  }
}

function setup() {
  vi.useFakeTimers()
  const send = vi.fn<typeof fetch>(async () => new Response())
  const decode = vi.fn(async () => {})
  const screen = Object.assign(new EventTarget(), { innerHeight: 100 })
  const html = { lang: 'en' }
  const first = card()
  /** A part of the page, of which one is shown and one is not. */
  const part = (hidden: boolean, cards: ReturnType<typeof card>[]) => ({
    hidden,
    cards,
    contains: (node: unknown) => cards.some((item) => item === node),
  })
  const all = part(false, [first])
  const following = part(true, [card()])
  const parts = [all, following]
  const root = Object.assign(new EventTarget(), {
    isConnected: true,
    querySelector: () => null,
    contains: (node: unknown) => parts.some((part) => part.contains(node)),
    querySelectorAll: (query: string) =>
      parts.flatMap((part) =>
        part.cards
          .filter((item) => item.matches(query))
          .map((item) =>
            Object.assign(item, {
              closest: (query: string) =>
                query === '[hidden]'
                  ? part.hidden
                    ? part
                    : null
                  : query === '.viewer'
                    ? item.viewer
                    : item.article,
            }),
          ),
      ),
  })
  const records: object[] = []
  const frames: FrameRequestCallback[] = []
  const pictures: Picture[] = []
  let refresh!: () => void
  class Observer {
    constructor(callback: (records: object[]) => void) {
      refresh = () => callback(this.takeRecords())
    }
    takeRecords = () => records.splice(0)
    observe() {}
    disconnect() {}
  }
  class Picture {
    src = ''
    decode = decode
    removeAttribute = vi.fn()
    remove = vi.fn()
    constructor() {
      pictures.push(this)
    }
  }
  vi.stubGlobal('MutationObserver', Observer)
  vi.stubGlobal('Image', Picture)
  vi.stubGlobal('window', screen)
  vi.stubGlobal('document', { documentElement: html })
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) =>
    frames.push(fn),
  )
  function attribute(target: object, attributeName: string) {
    records.push({ type: 'attributes', target, attributeName })
  }
  function toggle() {
    for (const part of parts) {
      part.hidden = !part.hidden
      attribute(part, 'hidden')
    }
  }
  return {
    first,
    all,
    following,
    html,
    root,
    send,
    decode,
    pictures,
    attribute,
    toggle,
    start: (language: 'ja' | 'en' = 'en') =>
      watchTranslatedImages(root as unknown as Element, language, send),
    refresh: () => refresh(),
    removed: (...removedNodes: object[]) =>
      records.push({ type: 'childList', removedNodes }),
    frame: () => frames.splice(0).forEach((fn) => fn(0)),
    original: () => root.dispatchEvent(new Event(TRANSLATION_ORIGINAL_EVENT)),
    /** What the viewer tells the page of its slides. */
    choose: (kind: TranslationChoice['kind']) =>
      root.dispatchEvent(
        new CustomEvent(READING_TRANSLATION_STATE_EVENT, { detail: { kind } }),
      ),
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('F50-AC295: Given a part that is not shown and previews, When originals load or cards arrive, Then only eligible covers that are shown are requested', async () => {
  const v = setup()
  const first = Promise.withResolvers<Response>()
  v.send.mockReturnValueOnce(first.promise).mockImplementation(
    (_, init) =>
      new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error()))
      }),
  )
  v.first.complete = false
  const far = Object.assign(card(), { src: cover.replace('1234', '4321') })
  far.top = 201
  v.all.cards.push(
    far,
    card('preview'),
    card('in an article'),
    Object.assign(card(), { hidden: true }),
    Object.assign(card(), { naturalWidth: 0 }),
    Object.assign(card(), { src: 'https://other.test' + cover }),
  )
  v.start()
  expect(v.send).not.toHaveBeenCalled()
  v.first.complete = true
  v.root.dispatchEvent(new Event('load'))
  expect(v.send).toHaveBeenCalledWith(
    english,
    expect.objectContaining({ mode: 'same-origin' }),
  )
  const added = card()
  added.src = cover.replace('1234', '5678')
  v.all.cards.push(added)
  v.refresh()
  expect(v.send).toHaveBeenCalledTimes(2)
  far.top = 200
  window.dispatchEvent(new Event('scroll'))
  expect(v.send).toHaveBeenCalledTimes(2)
  first.resolve(new Response(null, { status: 204 }))
  await flush()
  expect(v.send).toHaveBeenCalledTimes(3)
  expect(v.send.mock.calls[2][0]).toBe(english.replace('1234', '4321'))
  v.toggle()
  v.refresh()
  expect(v.send).toHaveBeenCalledTimes(3)
  await flush()
  expect(v.send).toHaveBeenCalledTimes(4)
  expect(v.send.mock.calls[3][0]).toBe(english)
})

test.each([
  ['ja', ['YAPC::Tokyo', '2026', '']],
  ['en', ['星空の観察', 'YAPC::Tokyo', '2026', '']],
] as const)(
  'F50-AC295: Given slides with titles in Japanese, in Latin letters, in neither and with none, When a reader in %s sees their covers, Then those that may be in another language are asked for: %j',
  async (language, expected) => {
    const v = setup()
    v.html.lang = language
    const titles = ['星空の観察', 'YAPC::Tokyo', '2026', '']
    const url = (n: number) => cover.replace('1234', `000${n}`)
    v.all.cards.splice(
      0,
      1,
      ...titles.map((alt, n) => Object.assign(card(), { alt, src: url(n) })),
    )
    v.send.mockResolvedValue(new Response(null, { status: 204 }))
    v.start(language)
    await flush()
    expect(v.send.mock.calls.map(([asked]) => asked)).toEqual(
      expected.map((title) =>
        url(titles.indexOf(title)).replace('/covers/', `/covers/${language}/`),
      ),
    )
  },
)

test('F50-AC295: Given covers with the title beside them, When a title is translated in its place before its cover is there, Then each is asked for by the title it came with', async () => {
  const v = setup()
  v.html.lang = 'ja'
  const beside = (textContent: string, n: number) =>
    Object.assign(card(), {
      complete: false,
      src: cover.replace('1234', `000${n}`),
      previousElementSibling: { textContent },
    })
  const japanese = beside('星空の観察', 1)
  const other = beside('Color spaces', 2)
  v.all.cards.splice(0, 1, japanese, other)
  v.send.mockResolvedValue(new Response(null, { status: 204 }))
  v.start('ja')
  other.previousElementSibling.textContent = '色空間'
  japanese.complete = other.complete = true
  v.root.dispatchEvent(new Event('load'))
  await flush()
  expect(v.send.mock.calls.map(([asked]) => asked)).toEqual([
    other.src.replace('/covers/', '/covers/ja/'),
  ])
})

test.each(['asked for', 'read'])(
  'F50-AC295: Given one cover translated and one being %s, When the reader opens a slide and comes back to the page as it was, Then the first is still there and the other comes',
  async (phase) => {
    const v = setup()
    const later = Object.assign(card(), { src: cover.replace('1234', '5678') })
    const url = later.src.replace('/covers/', '/covers/en/')
    v.start()
    await flush()
    v.frame()
    v.frame()
    // A browser that keeps the page for the way back may never end either.
    if (phase === 'read')
      v.decode.mockImplementationOnce(() => new Promise(() => {}))
    else v.send.mockImplementationOnce(() => new Promise(() => {}))
    v.all.cards.push(later)
    v.refresh()
    await flush()
    window.dispatchEvent(new Event('pagehide'))
    v.refresh()
    await flush()
    expect(v.send.mock.calls.map(([asked]) => asked)).toEqual([english, url])
    window.dispatchEvent(new Event('pageshow'))
    await flush()
    v.frame()
    v.frame()
    expect(v.send.mock.calls.slice(2).map(([asked]) => asked)).toEqual([url])
    expect(later.after).toHaveBeenCalledOnce()
    expect(v.pictures[0].remove).not.toHaveBeenCalled()
  },
)

test('F50-AC296, F50-AC314: Given a cover in a list under slides and a page of other slides in their article, When both are translated, Then each tells the viewer what it is, whose mark leads back', async () => {
  const v = setup()
  const article = new EventTarget()
  const viewer = new EventTarget()
  const told = vi.fn()
  article.addEventListener(TRANSLATED_PAGE_EVENT, told)
  const around = vi.fn()
  viewer.addEventListener(TRANSLATED_AROUND_EVENT, around)
  viewer.addEventListener(TRANSLATED_PAGE_EVENT, around)
  v.first.viewer = viewer
  const page = Object.assign(card(), {
    article,
    src: cover.replace('1234', '5678').replace('.jpg', '/3.jpg'),
  })
  v.all.cards.push(page)
  v.start()
  await flush()
  expect(v.send.mock.calls.map(([asked]) => asked)).toEqual([
    english,
    page.src.replace('/covers/', '/covers/en/'),
  ])
  expect(told).not.toHaveBeenCalled()
  expect(around).not.toHaveBeenCalled()
  v.frame()
  v.frame()
  expect(v.first.after).toHaveBeenCalledOnce()
  expect(page.after).toHaveBeenCalledOnce()
  expect(told).toHaveBeenCalledOnce()
  expect(around).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ type: TRANSLATED_AROUND_EVENT }),
  )
})

test('F50-AC303: Given lists under the slides, When the reader turns the slides to their own words and back, Then the covers follow', async () => {
  const v = setup()
  const shown = async () => {
    v.refresh()
    await flush()
    v.frame()
    v.frame()
    return v.pictures.filter(({ remove }) => !remove.mock.calls.length).length
  }
  v.start()
  expect(await shown()).toBe(1)
  v.choose('auto-seen')
  expect(await shown()).toBe(1)
  v.choose('original')
  expect(await shown()).toBe(0)
  v.choose('auto-seen')
  expect(await shown()).toBe(1)
  expect(v.first.after).toHaveBeenCalledTimes(2)
})

test('F50-AC238, F44-AC52: Given a cover in two widths, When it is shown, Then the translated one is as wide, and a picture of the author’s own is left alone', async () => {
  const v = setup()
  const small = cover
    .replace('/covers/', '/covers/small/480/')
    .replace('.jpg', '.webp')
  const wide = small.replace('480', '960')
  Object.assign(v.first, {
    src: small,
    srcset: `${small} 480w, ${wide} 960w`,
    currentSrc: 'https://slide.example' + wide,
  })
  const own = card()
  own.src = small.replace('1234', '5678')
  own.getAttribute = (name: string) =>
    ({ src: own.src, 'data-own': '' })[name] ?? null
  v.all.cards.push(own)
  v.start()
  await flush()
  expect(v.send.mock.calls.map(([url]) => url)).toEqual([
    wide.replace('/960/', '/960/en/'),
  ])
})

test('F50-AC252, F03-AC292: Given an original that is still coming forward, When its translation is ready, Then it is covered as soon as it is at rest', async () => {
  const v = setup()
  Object.assign(v.html, { dataset: { covers: '' } })
  const { parentElement: holder } = v.first
  Object.assign(holder, { dataset: { holdName: '' } })
  v.start()
  await flush()
  await flush()
  for (let frames = 0; frames < 30; frames++) v.frame()
  expect(v.decode).toHaveBeenCalledTimes(1)
  expect(v.first.after).not.toHaveBeenCalled()
  holder.dataset.loaded = ''
  v.frame()
  expect(v.first.after).toHaveBeenCalledExactlyOnceWith(v.pictures[0])
})

function unchanged(image: ReturnType<typeof card>) {
  expect(image.src).toBe(cover)
  expect(image.hidden).toBe(false)
  expect(image.parentElement.dataset).toEqual({ loaded: '' })
}

test('F50-AC252: Given a loaded original, When decoding completes, Then one decoded layer appears above the unchanged original', async () => {
  const v = setup()
  const body = Promise.withResolvers<ArrayBuffer>()
  const decoded = Promise.withResolvers<void>()
  const response = new Response()
  vi.spyOn(response, 'arrayBuffer').mockReturnValue(body.promise)
  v.send.mockResolvedValueOnce(response)
  v.decode.mockReturnValueOnce(decoded.promise)
  v.start()
  await flush()
  expect(v.pictures).toHaveLength(0)
  v.first.top = 201
  body.resolve(new ArrayBuffer(1))
  await flush()
  expect(v.pictures).toHaveLength(0)
  v.first.top = 0
  window.dispatchEvent(new Event('resize'))
  expect(v.decode).toHaveBeenCalledOnce()
  unchanged(v.first)
  expect(v.first.after).not.toHaveBeenCalled()
  v.attribute(card('preview'), 'src')
  decoded.resolve()
  await flush()
  v.frame()
  expect(v.first.after).not.toHaveBeenCalled()
  v.frame()
  const [layer] = v.pictures
  expect(layer).toMatchObject({
    src: english,
    alt: '',
    referrerPolicy: 'no-referrer',
  })
  expect(v.first.after.mock.calls[0][0]).toBe(layer)
  v.removed()
  v.refresh()
  v.toggle()
  v.refresh()
  v.toggle()
  v.refresh()
  expect(v.first.after).toHaveBeenCalledOnce()
  expect(layer.remove).not.toHaveBeenCalled()
  expect(v.send).toHaveBeenCalledTimes(2)
  unchanged(v.first)
})

test.each([204, 404, 503, 'fetch', 'body', 'decode'])(
  'F50-AC252: Given an unsuccessful image (%s), When the list refreshes, Then the original remains unchanged',
  async (failure) => {
    const v = setup()
    const response = new Response(null, {
      status: typeof failure === 'number' ? failure : 200,
      headers: failure === 503 ? undefined : { 'Retry-After': '1' },
    })
    if (failure === 'body')
      vi.spyOn(response, 'arrayBuffer').mockRejectedValue(new Error())
    if (failure === 'fetch') v.send.mockRejectedValue(new Error())
    else v.send.mockResolvedValue(response)
    if (failure === 'decode') v.decode.mockRejectedValue(new Error())
    v.start()
    await vi.runAllTimersAsync()
    v.refresh()
    v.frame()
    v.frame()
    expect(v.send).toHaveBeenCalledOnce()
    expect(v.pictures).toHaveLength(failure === 'decode' ? 1 : 0)
    expect(v.first.after).not.toHaveBeenCalled()
    unchanged(v.first)
  },
)

type View = ReturnType<typeof setup>

const changes: Record<string, (v: View) => void> = {
  language: (v) => {
    v.html.lang = 'ja'
  },
  'language round trip': (v) => v.attribute(v.html, 'lang'),
  'source round trip': (v) => v.attribute(v.first, 'src'),
  version: (v) => {
    v.first.src = cover.replace('1234', '4321')
  },
  replacement: (v) => {
    v.all.cards.splice(0, 1, card())
  },
  move: (v) => {
    v.first.parentElement = { dataset: { loaded: '' } }
  },
  reinsertion: (v) => v.removed(v.first),
  'hidden round trip': (v) => {
    v.toggle()
    v.toggle()
  },
  selection: (v) => v.original(),
  disconnect: (v) => {
    v.root.isConnected = false
  },
}

test.each(
  [...Object.keys(changes), 'cleanup'].flatMap((change) =>
    ['fetch', 'body', 'decode', 'paint'].map((stage) => ({ change, stage })),
  ),
)(
  'F50-AC224: Given a pending image at $stage, When $change occurs, Then the stale result cannot replace any cover',
  async ({ change, stage }) => {
    const v = setup()
    const reply = Promise.withResolvers<Response>()
    const body = Promise.withResolvers<ArrayBuffer>()
    const response = new Response()
    vi.spyOn(response, 'arrayBuffer').mockReturnValue(body.promise)
    const decoded = Promise.withResolvers<void>()
    v.send.mockReturnValue(Promise.withResolvers<Response>().promise)
    v.send.mockReturnValueOnce(reply.promise)
    v.decode.mockReturnValueOnce(decoded.promise)
    const stop = v.start()
    const count = stage === 'fetch' || stage === 'body' ? 0 : 1
    if (stage !== 'fetch') reply.resolve(response)
    if (count) body.resolve(new ArrayBuffer(1))
    if (stage === 'paint') decoded.resolve()
    await flush()
    expect(v.pictures).toHaveLength(count)
    v.frame()
    if (change === 'cleanup') stop?.()
    else changes[change](v)
    reply.resolve(response)
    body.resolve(new ArrayBuffer(1))
    decoded.resolve()
    await flush()
    v.frame()
    v.frame()
    expect(v.pictures).toHaveLength(count)
    expect(v.first.after).not.toHaveBeenCalled()
    expect(v.all.cards[0].after).not.toHaveBeenCalled()
  },
)

test.each(['success', 'failure'])(
  'F50-AC224: Given a newer result, When an old %s arrives last, Then only the newer layer stays',
  async (outcome) => {
    const v = setup()
    const old = Promise.withResolvers<void>()
    v.decode.mockReturnValueOnce(old.promise)
    v.start()
    await flush()
    v.removed(v.first)
    v.refresh()
    expect(v.send.mock.calls[0][1]?.signal?.aborted).toBe(true)
    await flush()
    v.frame()
    v.frame()
    if (outcome === 'success') old.resolve()
    else old.reject(new Error())
    await flush()
    v.frame()
    v.frame()
    v.refresh()
    expect(v.pictures).toHaveLength(2)
    expect(v.first.after).toHaveBeenCalledOnce()
    expect(v.first.after.mock.calls[0][0]).toBe(v.pictures[1])
    expect(v.pictures[1].remove).not.toHaveBeenCalled()
  },
)

test.each([true, false])(
  'F50-AC303: Given translated covers, When the original event arrives while another part is shown (%s), Then every part and later cards stay original',
  async (following) => {
    const v = setup()
    v.start()
    for (let i = 0; i < 2; i++) {
      await flush()
      v.frame()
      v.frame()
      if (i === 0 || !following) v.toggle()
      v.refresh()
    }
    expect(v.pictures).toHaveLength(2)
    v.original()
    for (const layer of v.pictures) expect(layer.remove).toHaveBeenCalledOnce()
    v.all.cards.push(card())
    v.following.cards.push(card())
    v.refresh()
    v.toggle()
    window.dispatchEvent(new Event('scroll'))
    expect(v.send).toHaveBeenCalledTimes(2)
  },
)

test('F50-AC300, F50-AC303: Given covers that came in the language of the reader, When the original is chosen, Then those there, one added later and one named anew are all in their own words, until the translation is chosen again and they are as they came', async () => {
  const v = setup()
  const sources =
    '/covers/small/480/en/a.webp 480w, /covers/small/960/en/a.webp 960w'
  const own = '/covers/small/480/a.webp 480w, /covers/small/960/a.webp 960w'
  v.first.src = english
  v.first.srcset = sources
  const stop = v.start()
  v.choose('original')
  expect(v.first.src).toBe(cover)
  expect(v.first.srcset).toBe(own)
  const added = card()
  const replaced = card()
  added.src = replaced.src = english
  v.all.cards.push(added, replaced)
  v.refresh()
  expect([added.src, replaced.src]).toEqual([cover, cover])
  added.src = english
  added.srcset = sources
  v.attribute(added, 'src')
  v.refresh()
  expect(added.src).toBe(cover)
  expect(added.srcset).toBe(own)
  // The first has no cover of its own, and another version comes to the third.
  v.first.hidden = true
  const other = '/covers/22345678-1234-4123-8123-123456789abc.jpg'
  replaced.src = other
  v.send.mockClear()
  v.choose('auto-seen')
  for (const image of [v.first, added])
    expect([image.src, image.srcset, image.hidden]).toEqual([
      english,
      sources,
      false,
    ])
  expect(replaced.src).toBe(other)
  await flush()
  // The browser has those that came with the page.
  expect(v.send.mock.calls.map(([url]) => url)).toEqual([
    other.replace('/covers/', '/covers/en/'),
  ])
  stop()
})

test('F50-AC303: Given a reader who chose the original before the covers of the page were at work, When they are, Then those that came in the language of the reader are in their own words and none is asked for, until the translation is chosen', async () => {
  const v = setup()
  const came = card()
  came.src = english.replace('1234', '5678')
  v.all.cards.push(came)
  v.root.addEventListener(READING_TRANSLATION_SYNC_EVENT, () =>
    v.choose('original'),
  )
  const stop = v.start()
  v.refresh()
  await flush()
  expect(came.src).toBe(cover.replace('1234', '5678'))
  expect(v.send).not.toHaveBeenCalled()
  v.choose('auto-seen')
  await flush()
  expect(came.src).toBe(english.replace('1234', '5678'))
  expect(v.send.mock.calls.map(([asked]) => asked)).toEqual([english])
  stop()
})
