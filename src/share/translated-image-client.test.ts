import { afterEach, expect, test, vi } from 'vitest'
import { OPEN_PANEL } from './list-title-translation'
import { watchTranslatedImages } from './translated-image-client'
import { TRANSLATION_ORIGINAL_EVENT } from './viewer-translation-events'

const cover = '/covers/12345678-1234-4123-8123-123456789abc.jpg'
const english = cover.replace('/covers/', '/covers/en/')
const selector =
  '.timeline-card-body a.card-cover.compact-slide .deck-cover > img[data-cover]'
const flush = () => vi.advanceTimersByTimeAsync(0)

function card(role = 'cover') {
  return {
    src: cover,
    hidden: false,
    complete: true,
    naturalWidth: 100,
    top: 0,
    parentElement: { dataset: { loaded: '' } },
    after: vi.fn(),
    matches: (query: string) => role === 'cover' && query === selector,
    closest: () => null,
    getAttribute(name: string) {
      return name === 'src' ? this.src : null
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
  const root = Object.assign(new EventTarget(), {
    isConnected: true,
    querySelector(query: string): unknown {
      if (query === OPEN_PANEL) return panels.find((panel) => !panel.hidden)
    },
  })
  function panel(hidden: boolean, cards: ReturnType<typeof card>[]) {
    return {
      hidden,
      cards,
      parentElement: root,
      contains: (node: unknown) => cards.some((item) => item === node),
      querySelectorAll: (query: string) =>
        cards.filter((c) => c.matches(query)),
    }
  }
  const all = panel(false, [first])
  const following = panel(true, [card()])
  const panels = [all, following]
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
  vi.stubGlobal('document', {
    documentElement: html,
    querySelector: () => root,
  })
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) =>
    frames.push(fn),
  )
  function attribute(target: object, attributeName: string) {
    records.push({ type: 'attributes', target, attributeName })
  }
  function toggle() {
    for (const panel of panels) {
      panel.hidden = !panel.hidden
      attribute(panel, 'hidden')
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
    start: (enabled = true) =>
      watchTranslatedImages(
        document.querySelector('.home-tabs')!,
        enabled,
        'en',
        send,
      ),
    refresh: () => refresh(),
    removed: (...removedNodes: object[]) =>
      records.push({ type: 'childList', removedNodes }),
    frame: () => frames.splice(0).forEach((fn) => fn(0)),
    original: () => root.dispatchEvent(new Event(TRANSLATION_ORIGINAL_EVENT)),
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('F50-AC237: Given both panels and previews, When originals load or cards arrive, Then only eligible open covers are requested', async () => {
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
    card('other list'),
    Object.assign(card(), { hidden: true }),
    Object.assign(card(), { naturalWidth: 0 }),
    Object.assign(card(), { src: 'https://other.test' + cover }),
  )
  expect(v.start(false)).toBeUndefined()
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
  'tab round trip': (v) => {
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
  'F50-AC254: Given translated covers, When the original event arrives with Following open=%s, Then both panels and later cards stay original',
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
