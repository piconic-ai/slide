import { afterEach, expect, test, vi } from 'vitest'
import { watchListTitleTranslation } from './list-title-translation-client'
import { createTranslationChoice } from './translation-choice-client'
import {
  READING_TRANSLATION_STATE_EVENT,
  READING_TRANSLATION_SYNC_EVENT,
} from './viewer-translation-events'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function cardAt(top: number, index: number) {
  const title = `星 ${index}`
  const name = { nodeType: 3, data: title }
  const cover = { nodeType: 3, data: title }
  const extra = { nodeType: 8, data: 'marker' }
  return {
    top,
    title,
    name,
    cover,
    extra,
    connected: true,
    dataset: { translationHandle: 'alice', translationSlug: String(index) },
    querySelector: (selector: string) =>
      // The link of its cover, whose label another test looks at.
      selector === 'a.slide'
        ? null
        : {
            childNodes: [extra, selector === '.citation-title' ? name : cover],
          },
    getBoundingClientRect() {
      return { top: this.top, bottom: this.top + 100 }
    },
    read: () => [name.data, cover.data],
  }
}

function setup(tops: number[]) {
  vi.useFakeTimers()
  const cards = tops.map(cardAt)
  const grid = {
    isConnected: true,
    hidden: false,
    hasAttribute(key: string) {
      return key === 'hidden' && this.hidden
    },
    parentElement: {},
    querySelectorAll: () => cards.filter((card) => card.connected),
    contains: (card: (typeof cards)[number]) => card.connected,
  }
  const screen = Object.assign(new EventTarget(), { innerHeight: 800 })
  vi.stubGlobal('window', screen)
  vi.stubGlobal('document', {})
  vi.stubGlobal('Node', { TEXT_NODE: 3 })
  let removed: () => void
  vi.stubGlobal(
    'MutationObserver',
    class {
      observing = false
      constructor(callback: (records: MutationRecord[]) => void) {
        removed = () => {
          if (this.observing)
            callback([{ type: 'childList' } as MutationRecord])
        }
      }
      observe() {
        this.observing = true
      }
      disconnect() {
        this.observing = false
      }
    },
  )
  const margins: string[] = []
  let intersect: () => void
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(
        callback: (entries: unknown[]) => void,
        options: IntersectionObserverInit,
      ) {
        margins.push(options.rootMargin!)
        intersect = () => callback([])
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  const replies: PromiseWithResolvers<Response>[] = []
  const send = vi.fn((_url: string, _init: RequestInit) => {
    const reply = Promise.withResolvers<Response>()
    replies.push(reply)
    return reply.promise
  })
  vi.stubGlobal('fetch', send)
  const choice = createTranslationChoice()
  const onShown = vi.fn()
  const page = Object.assign(new EventTarget(), {
    querySelector: (): Element | null => null,
  })
  const state = (kind: string) =>
    page.dispatchEvent(
      new CustomEvent(READING_TRANSLATION_STATE_EVENT, { detail: { kind } }),
    )
  const start = (timeline = false) =>
    watchListTitleTranslation(grid as unknown as Element, {
      mode: timeline ? 'timeline' : 'list',
      choice,
      page: page as unknown as Element,
      target: 'en',
      caps: { maxSentences: 200, maxSentenceChars: 2000, maxTotalChars: 10000 },
    })
  const finish = async (results: unknown[], index = 0) => {
    replies[index].resolve(Response.json({ results }))
    await vi.advanceTimersByTimeAsync(0)
  }
  return {
    cards,
    grid,
    screen,
    margins,
    hide: () => screen.dispatchEvent(new Event('pagehide')),
    restore: () =>
      screen.dispatchEvent(
        Object.assign(new Event('pageshow'), { persisted: true }),
      ),
    signal: (index = 0) => send.mock.calls[index][1].signal!,
    choice,
    onShown,
    state,
    /** When the page is asked which words it is to be in. */
    whenAsked: (answer: () => void) =>
      page.addEventListener(READING_TRANSLATION_SYNC_EVENT, answer),
    start,
    send,
    replies,
    finish,
    body: (index = 0) => JSON.parse(String(send.mock.calls[index][1].body)),
    intersect: () => intersect(),
    removed: () => removed(),
    scroll: () => screen.dispatchEvent(new Event('scroll')),
  }
}

const success = { translated: true, texts: ['<Stars>'] }

function viewerList(tops: number[], original = false) {
  const view = setup(tops)
  const notice = {
    appendChild: vi.fn(),
    setAttribute: vi.fn(),
    remove: vi.fn(),
  }
  vi.stubGlobal('document', { createElement: () => notice })
  const first = { parentElement: { insertBefore: vi.fn() } }
  const slots = Array.from({ length: 4 }, () => ({}))
  const viewer = Object.assign(new EventTarget(), view.grid, {
    querySelectorAll: (selector: string) =>
      selector === '[data-reader-lists]' ? slots : view.cards,
    querySelector: (selector: string) =>
      selector !== ':scope > .page' && view.cards.length ? first : null,
  })
  const state = (kind: string) =>
    viewer.dispatchEvent(
      new CustomEvent(READING_TRANSLATION_STATE_EVENT, { detail: { kind } }),
    )
  if (original)
    viewer.addEventListener(READING_TRANSLATION_SYNC_EVENT, () =>
      state('original'),
    )
  const stop = watchListTitleTranslation(viewer as unknown as Element, {
    page: viewer as unknown as Element,
    mode: { kind: 'viewer', notice: {} as Element },
    choice: view.choice,
    onShown: view.onShown,
    target: 'en',
    caps: { maxSentences: 200, maxSentenceChars: 2000, maxTotalChars: 10000 },
  })
  vi.advanceTimersByTime(0)
  return { ...view, state, stop, notice, first }
}

test('F50-AC294: Given one distant viewer card, When its identity changes before approach, Then the empty notice is removed without a request', () => {
  const view = viewerList([2000])
  view.notice.remove.mockClear()
  view.cards[0].dataset.translationSlug = 'changed'
  view.cards[0].top = 100
  view.intersect()
  vi.advanceTimersByTime(0)
  expect(view.notice.remove).toHaveBeenCalledOnce()
  expect(view.send).not.toHaveBeenCalled()
  view.stop()
})

test('F50-AC269 F50-AC160: Given duplicate viewer titles, When identical fragments replace translated and pending cards, Then neither cached nor late text crosses the replacement', async () => {
  const view = viewerList([])
  const pending = cardAt(2000, 0)
  view.cards.push(cardAt(20, 0), cardAt(40, 0), pending)
  view.removed()
  vi.advanceTimersByTime(0)
  expect(view.first.parentElement.insertBefore).toHaveBeenCalledWith(
    view.notice,
    view.first,
  )
  const item = { handle: 'alice', slug: '0', title: '星 0' }
  expect(view.body().items).toEqual([item, item])
  await view.finish([success, success])
  expect(view.onShown).toHaveBeenLastCalledWith(true)
  pending.top = 50
  view.scroll()
  vi.advanceTimersByTime(0)
  for (const old of view.cards) old.connected = false
  const fresh = cardAt(20, 0)
  view.cards.splice(0, 3, fresh)
  view.removed()
  vi.advanceTimersByTime(0)
  expect(view.body(2)).toEqual(view.body(1))
  await view.finish([success], 1)
  expect(pending.read()).toEqual([pending.title, pending.title])
  expect(fresh.read()).toEqual([fresh.title, fresh.title])
  expect(view.onShown).toHaveBeenLastCalledWith(false)
  await view.finish([{ translated: true, texts: ['New'] }], 2)
  expect(fresh.read()).toEqual(['New', 'New'])
  expect(view.onShown).toHaveBeenLastCalledWith(true)
  view.stop()
})

test('F50-AC269 F50-AC294 F50-AC292: Given original at initial sync, When a viewer fragment arrives, Then the titles are immediately readable and only automatic mode posts them', async () => {
  const view = viewerList([20], true)
  view.cards.push(cardAt(40, 1))
  view.removed()
  view.state('invalid')
  vi.advanceTimersByTime(0)
  for (const card of view.cards)
    expect(card.read()).toEqual([card.title, card.title])
  expect(view.send).not.toHaveBeenCalled()
  view.state('auto-seen')
  vi.advanceTimersByTime(0)
  expect(view.body().items).toHaveLength(2)
  await view.finish([{ translated: false }, { translated: false }])
  expect(view.onShown).toHaveBeenLastCalledWith(false)
  view.stop()
  view.state('original')
  expect(view.choice.read().kind).toBe('auto-unseen')
})

test('F50-AC162: Given translated and pending titles, When the viewer chooses original and resumes, Then only missing nearby cards are requested and stale replies do not overwrite them', async () => {
  const view = viewerList([20, 2000])
  const [first, second] = view.cards
  await view.finish([success])
  second.top = 40
  view.scroll()
  vi.advanceTimersByTime(0)
  view.state('original')
  expect(view.signal(1).aborted).toBe(true)
  expect(first.read()).toEqual([first.title, first.title])
  const extra = cardAt(60, 2)
  view.cards.push(extra, cardAt(3000, 3))
  view.removed()
  vi.advanceTimersByTime(0)
  for (const card of view.cards)
    expect(card.read()).toEqual([card.title, card.title])
  expect(view.send).toHaveBeenCalledTimes(2)
  view.state('auto-seen')
  expect(first.read()).toEqual(['<Stars>', '<Stars>'])
  vi.advanceTimersByTime(0)
  const items: { slug: string }[] = view.body(2).items
  expect(items.map((item) => item.slug)).toEqual(['1', '2'])
  await view.finish([success, success], 2)
  await view.finish([{ translated: true, texts: ['Old'] }], 1)
  expect(second.read()).toEqual(['<Stars>', '<Stars>'])
  expect(extra.read()).toEqual(['<Stars>', '<Stars>'])
  view.stop()
})

test('F50-AC151 F50-AC303 F50-AC292: Given a timeline with no initial candidates, When cards arrive, Then only eligible titles are posted once', async () => {
  const view = setup([])
  view.start(true)
  const titles = ['星', 'Stars', '  ', '星'.repeat(2001), '月']
  for (const [i, text] of titles.entries()) {
    const card = cardAt(10, i)
    card.name.data = card.cover.data = text
    if (i === 4) Reflect.deleteProperty(card.dataset, 'translationHandle')
    view.cards.push(card)
  }
  view.removed()
  expect(view.cards.map((card) => card.read())).toEqual(
    titles.map((title) => [title, title]),
  )
  vi.advanceTimersByTime(0)
  expect(view.body().items).toEqual([
    { handle: 'alice', slug: '0', title: '星' },
  ])
  await view.finish([success])
  view.removed()
  vi.advanceTimersByTime(0)
  expect(view.send).toHaveBeenCalledOnce()
  expect(view.cards[0].read()).toEqual(['<Stars>', '<Stars>'])
})

function timeline() {
  const view = setup([20])
  const other = { ...view.grid, querySelectorAll: () => [] }
  Object.assign(view.grid.parentElement, {
    querySelector: () => {
      if (!view.grid.hidden) return view.grid
      return other.hidden ? null : other
    },
  })
  function open(panel: 'all' | 'following' | null) {
    view.grid.hidden = panel !== 'all'
    other.hidden = panel !== 'following'
    view.removed()
    vi.advanceTimersByTime(0)
  }
  view.start(true)
  vi.advanceTimersByTime(0)
  return { ...view, open, card: view.cards[0] }
}

test.each(['refusal', 'failure'])(
  'F50-AC303: Given a %s, When the reader returns to the tab, Then the original remains without another request',
  async (result) => {
    const view = timeline()
    await view.finish(result === 'refusal' ? [{ translated: false }] : [])
    view.open('following')
    view.open('all')
    expect(view.send).toHaveBeenCalledOnce()
    expect(view.card.read()).toEqual([view.card.title, view.card.title])
    expect(view.choice.read().kind).toBe('auto-unseen')
  },
)

test.each(['before', 'after'])(
  'F50-AC303: Given a pending title, When the reader returns %s the reply, Then only the open panel shows the translation without resending',
  async (order) => {
    const view = timeline()
    view.open('following')
    expect(view.signal().aborted).toBe(false)
    if (order === 'before') view.open('all')
    await view.finish([success])
    if (order === 'after') {
      expect(view.card.read()).toEqual([view.card.title, view.card.title])
      expect(view.choice.read().kind).toBe('auto-unseen')
      view.open('all')
    }
    expect(view.card.read()).toEqual(['<Stars>', '<Stars>'])
    expect(view.send).toHaveBeenCalledOnce()
  },
)

test('F50-AC303: Given a gap between open panels, When a panel reopens, Then translation resumes and the original choice still works', async () => {
  const view = timeline()
  view.open(null)
  await view.finish([success])
  view.open('all')
  expect(view.card.read()).toEqual(['<Stars>', '<Stars>'])
  view.state('original')
  expect(view.card.read()).toEqual([view.card.title, view.card.title])
})

test('F50-AC303: Given a pending title in a hidden tab, When the page is hidden and restored, Then the interrupted title is retried on return', async () => {
  const view = timeline()
  view.open('following')
  view.hide()
  expect(view.signal().aborted).toBe(true)
  view.restore()
  view.open('all')
  expect(view.body(1)).toEqual(view.body())
  await view.finish([success], 1)
  await view.finish([{ translated: false }])
  expect(view.card.read()).toEqual(['<Stars>', '<Stars>'])
})

test.each(['author', 'slug', 'title'])(
  'F50-AC151 F50-AC303: Given a saved translation, When the %s changes, Then the card requests its own translation',
  async (field) => {
    const view = timeline()
    await view.finish([success])
    view.open('following')
    if (field === 'author') view.card.dataset.translationHandle = 'bob'
    if (field === 'slug') view.card.dataset.translationSlug = 'other'
    if (field === 'title') view.card.name.data = view.card.cover.data = '月'
    view.open('all')
    const title = field === 'title' ? '月' : '星 0'
    expect(view.card.read()).toEqual([title, title])
    expect(view.body(1).items).toEqual([
      {
        handle: field === 'author' ? 'bob' : 'alice',
        slug: field === 'slug' ? 'other' : '0',
        title,
      },
    ])
  },
)

test('F50-AC151: Given an ineligible title, When unrelated children change, Then no translation is asked for until its title changes', () => {
  const view = setup([20])
  const [card] = view.cards
  card.name.data = card.cover.data = 'Stars'
  view.start(true)
  view.removed()
  view.removed()
  vi.advanceTimersByTime(0)
  expect(view.send).not.toHaveBeenCalled()
  expect(card.read()).toEqual(['Stars', 'Stars'])
  card.name.data = card.cover.data = '月'
  view.removed()
  vi.advanceTimersByTime(0)
  expect(view.body().items[0].title).toBe('月')
})

test('F50-AC303: Given a queued title, When tabs switch before sending and back after translation, Then only the open panel sends and revisiting reuses its translation', async () => {
  const view = setup([20])
  const following = cardAt(20, 1)
  const other = { ...view.grid, querySelectorAll: () => [following] }
  Object.assign(view.grid.parentElement, {
    querySelector: () => (view.grid.hidden ? other : view.grid),
  })
  function chooseFollowing(open: boolean) {
    view.grid.hidden = open
    other.hidden = !open
    view.removed()
    vi.advanceTimersByTime(0)
  }
  view.start(true)
  chooseFollowing(true)
  expect(view.body().items).toEqual([
    { handle: 'alice', slug: '1', title: '星 1' },
  ])
  await view.finish([success])
  chooseFollowing(false)
  expect(view.body(1).items[0].slug).toBe('0')
  await view.finish([success], 1)
  chooseFollowing(true)
  expect(following.read()).toEqual(['<Stars>', '<Stars>'])
  expect(view.send).toHaveBeenCalledTimes(2)
  view.state('original')
  chooseFollowing(false)
  expect(following.read()).toEqual(['星 1', '星 1'])
  expect(view.cards[0].read()).toEqual(['星 0', '星 0'])
  expect(view.send).toHaveBeenCalledTimes(2)
})

test('F50-AC137: Given a regular card with a loaded cover, When translated and restored, Then both titles change together', async () => {
  const view = setup([10])
  const [card] = view.cards
  const query = card.querySelector
  Object.assign(card, {
    querySelector: (selector: string) =>
      selector === '.deck-cover > img[data-cover]'
        ? { hidden: false }
        : query(selector),
  })
  view.start()
  vi.advanceTimersByTime(0)
  await view.finish([success])
  expect(card.read()).toEqual(['<Stars>', '<Stars>'])
  view.state('original')
  expect(card.read()).toEqual([card.title, card.title])
})

test('F50-AC136: Given nearby cards on both sides, When one moves away before sending, Then only the remaining titles are posted nearest first', () => {
  const view = setup([1600, -200, 20, -901])
  view.start()
  view.cards[0].top++
  view.intersect()
  vi.advanceTimersByTime(0)
  expect(view.send).toHaveBeenCalledTimes(1)
  expect(view.send).toHaveBeenCalledWith(
    '/api/public/translations/titles',
    expect.objectContaining({ method: 'POST' }),
  )
  expect(view.body()).toEqual({
    target: 'en',
    items: [
      { handle: 'alice', slug: '2', title: '星 2' },
      { handle: 'alice', slug: '1', title: '星 1' },
    ],
  })
})

test('Given a page served with no referrer, When the titles are posted, Then the request sets no fetch mode so Firefox and WebKit send the real Origin', () => {
  const view = setup([20])
  view.start()
  view.intersect()
  vi.advanceTimersByTime(0)
  const call = view.send.mock.calls[0]
  expect(call).toHaveProperty('1.method', 'POST')
  expect(call).not.toHaveProperty('1.mode')
})

test('F50-AC136: Given 41 visible titles, When notifications repeat, Then requests contain 40 and one without resending', () => {
  const view = setup(Array(41).fill(20))
  view.start()
  vi.advanceTimersByTime(0)
  view.scroll()
  view.intersect()
  vi.advanceTimersByTime(0)
  expect(view.send).toHaveBeenCalledTimes(2)
  expect(view.body().items).toHaveLength(40)
  expect(view.body(1).items).toEqual([
    { handle: 'alice', slug: '40', title: '星 40' },
  ])
})

test('F50-AC136: Given distant cards, When resizing and scrolling bring them near, Then all three titles are posted together', () => {
  const view = setup([1900, 2000, 2100])
  const [near, jump, seen] = view.cards
  view.start()
  view.screen.innerHeight = 900
  view.screen.dispatchEvent(new Event('resize'))
  expect(view.margins).toEqual(['800px 0px', '900px 0px'])
  expect(view.send).not.toHaveBeenCalled()
  near.top = 1800
  view.intersect()
  jump.top = seen.top = 10
  view.scroll()
  vi.advanceTimersByTime(0)
  expect(view.body().items).toHaveLength(3)
})

test('F50-AC137 F50-AC303 F50-AC292: Given a nearby card, When translation is requested, Then both titles show the original until the reply replaces them', async () => {
  const view = setup([20])
  const [card] = view.cards
  view.start()
  vi.advanceTimersByTime(0)
  expect(card.read()).toEqual([card.title, card.title])
  expect(view.choice.read().kind).toBe('auto-unseen')
  expect(card.dataset).not.toHaveProperty('titleTranslated')
  await view.finish([success])
  expect(card.read()).toEqual(['<Stars>', '<Stars>'])
  expect(card.extra.data).toBe('marker')
  expect(card.dataset).toHaveProperty('titleTranslated', '')
})

test('F50-AC136 F50-AC292: Given a card that leaves before sending, When it returns, Then the original is visible and the title is requested once', () => {
  const view = setup([2000])
  const [card] = view.cards
  view.start()
  card.top = 900
  view.scroll()
  card.top = 2000
  vi.advanceTimersByTime(0)
  expect(view.send).not.toHaveBeenCalled()
  card.top = 0
  view.scroll()
  expect(card.read()).toEqual([card.title, card.title])
  vi.advanceTimersByTime(0)
  expect(view.send).toHaveBeenCalledOnce()
})

test.each(['network', 'http', 'count'])(
  'F50-AC292: Given two pending titles, When a %s failure occurs, Then both originals remain visible and restoration does not retry them',
  async (failure) => {
    const view = setup([20, 200])
    view.start()
    vi.advanceTimersByTime(0)
    const [reply] = view.replies
    if (failure === 'network') reply.reject(new Error('offline'))
    else if (failure === 'http')
      reply.resolve(new Response(null, { status: 503 }))
    else await view.finish([success])
    await vi.advanceTimersByTimeAsync(0)
    for (const card of view.cards) {
      expect(card.read()).toEqual([card.title, card.title])
    }
    expect(view.choice.read().kind).toBe('auto-unseen')
    view.hide()
    view.restore()
    view.scroll()
    vi.advanceTimersByTime(0)
    expect(view.send).toHaveBeenCalledOnce()
  },
)

test('F50-AC292: Given a refusal and a changed title, When results arrive, Then only the unchanged success is displayed', async () => {
  const view = setup([10, 20, 30])
  view.start()
  vi.advanceTimersByTime(0)
  const [first, changed, last] = view.cards
  changed.name.data = 'Updated'
  await view.finish([{ translated: false }, success, success])
  expect(first.read()).toEqual([first.title, first.title])
  expect(changed.read()).toEqual(['Updated', changed.title])
  expect(last.read()).toEqual(['<Stars>', '<Stars>'])
})

test('F50-AC303: Given shown, pending and unsent titles, When original is chosen, Then all are restored and later work stops', async () => {
  const view = setup([10, 2000, 3000])
  const [, second, third] = view.cards
  view.start()
  vi.advanceTimersByTime(0)
  await view.finish([success])
  second.top = 20
  view.scroll()
  vi.advanceTimersByTime(0)
  third.top = 30
  view.scroll()
  view.state('original')
  expect(view.signal(1).aborted).toBe(true)
  view.restore()
  view.scroll()
  await view.finish([success], 1)
  expect(view.send).toHaveBeenCalledTimes(2)
  expect(view.choice.read().kind).toBe('original')
  for (const card of view.cards) {
    expect(card.read()).toEqual([card.title, card.title])
  }
})

test('F50-AC303: Given a reader who chose the original before the list was at work, When it is, Then no title is sent for until the translation is chosen', async () => {
  const view = setup([10])
  view.whenAsked(() => view.state('original'))
  view.start()
  view.scroll()
  vi.advanceTimersByTime(0)
  expect(view.send).not.toHaveBeenCalled()
  view.state('auto-seen')
  vi.advanceTimersByTime(0)
  await view.finish([success])
  expect(view.cards[0].read()).toEqual(['<Stars>', '<Stars>'])
})

test.each(['pagehide', 'removal', 'cleanup'])(
  'F50-AC292: Given a pending list, When %s occurs, Then observers and timers stop and late replies are ignored',
  async (event) => {
    const view = setup([10, 2000])
    const stop = view.start()
    vi.advanceTimersByTime(0)
    if (event === 'pagehide') view.screen.dispatchEvent(new Event(event))
    else if (event === 'removal') {
      view.grid.isConnected = false
      view.removed()
    } else stop()
    expect(view.signal().aborted).toBe(true)
    view.cards[1].top = 10
    view.intersect()
    view.scroll()
    await view.finish([success])
    expect(view.send).toHaveBeenCalledOnce()
    expect(view.cards[0].read()).toEqual(['星 0', '星 0'])
    expect(view.choice.read().kind).toBe('auto-unseen')
  },
)

test('F50-AC292: Given a removed card, When it returns before the response, Then the old request cannot update it', async () => {
  const view = setup([10, 20])
  const [removed, kept] = view.cards
  view.start()
  vi.advanceTimersByTime(0)
  removed.connected = false
  view.removed()
  removed.connected = true
  await view.finish([success, success])
  expect(removed.read()).toEqual([removed.title, removed.title])
  expect(kept.read()).toEqual(['<Stars>', '<Stars>'])
})

test('F50-AC293: Given mismatched titles and missing markers, When the list starts, Then invalid cards are skipped without posting', () => {
  const view = setup([10, 20, 30])
  view.cards[0].cover.data = 'Other'
  Reflect.deleteProperty(view.cards[1].dataset, 'translationHandle')
  Reflect.deleteProperty(view.cards[2].dataset, 'translationSlug')
  view.start()
  vi.advanceTimersByTime(0)
  expect(view.send).not.toHaveBeenCalled()
})

test('F50-AC136 F50-AC137 F50-AC303: Given a translated list, When restored from the page cache, Then the translation stays and newly nearby cards are posted', async () => {
  const view = setup([10, 2000])
  view.start()
  vi.advanceTimersByTime(0)
  await view.finish([success])
  view.hide()
  expect(view.cards[0].read()).toEqual(['<Stars>', '<Stars>'])
  expect(view.cards[0].dataset).toHaveProperty('titleTranslated', '')
  view.restore()
  view.cards[1].top = 20
  view.scroll()
  vi.advanceTimersByTime(0)
  expect(view.body(1).items).toEqual([
    { handle: 'alice', slug: '1', title: '星 1' },
  ])
  expect(view.cards[0].read()).toEqual(['<Stars>', '<Stars>'])
})

test.each(['before', 'after'])(
  'F50-AC136 F50-AC137 F50-AC292: Given an interrupted POST, When the abort completes %s restoration, Then the retry replaces both originals when it succeeds',
  async (order) => {
    const view = setup([20])
    const [card] = view.cards
    view.start()
    vi.advanceTimersByTime(0)
    view.hide()
    expect(view.signal().aborted).toBe(true)
    const completeAbort = async () => {
      view.replies[0].reject(view.signal().reason)
      await vi.advanceTimersByTimeAsync(0)
    }
    if (order === 'before') await completeAbort()
    view.restore()
    view.scroll()
    vi.advanceTimersByTime(0)
    expect(view.send).toHaveBeenCalledTimes(2)
    expect(view.body(1)).toEqual(view.body())
    if (order === 'after') await completeAbort()
    expect(card.read()).toEqual([card.title, card.title])
    await view.finish([success], 1)
    expect(card.read()).toEqual(['<Stars>', '<Stars>'])
  },
)

test('F50-AC136 F50-AC137: Given two pagehide events and a card approaching while away, When the list returns, Then one POST translates both cards and the interrupted reply cannot overwrite them', async () => {
  const view = setup([20, 2000])
  view.start()
  vi.advanceTimersByTime(0)
  view.hide()
  view.hide()
  view.cards[1].top = 900
  view.scroll()
  vi.advanceTimersByTime(0)
  expect(view.send).toHaveBeenCalledOnce()
  view.restore()
  vi.advanceTimersByTime(0)
  expect(view.send).toHaveBeenCalledTimes(2)
  expect(view.body(1).items).toEqual([
    { handle: 'alice', slug: '0', title: '星 0' },
    { handle: 'alice', slug: '1', title: '星 1' },
  ])
  await view.finish([success, success], 1)
  await view.finish([{ translated: true, texts: ['Stale'] }])
  for (const card of view.cards)
    expect(card.read()).toEqual(['<Stars>', '<Stars>'])
})

test('F50-AC136: Given an unsent card, When restored from the page cache, Then its title is requested once', () => {
  const view = setup([20])
  view.start()
  view.hide()
  view.restore()
  vi.advanceTimersByTime(0)
  expect(view.send).toHaveBeenCalledOnce()
})

test('F50-AC292: Given a pending title, When the request times out before pagehide, Then restoration skips the retry and ignores a late success', async () => {
  const view = setup([20])
  const timeout = new AbortController()
  const timer = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal)
  try {
    view.start()
    vi.advanceTimersByTime(0)
    expect(timer).toHaveBeenCalledWith(15_000)
    timeout.abort()
    expect(view.signal().aborted).toBe(true)
    view.hide()
    view.restore()
    await view.finish([success])
    expect(view.send).toHaveBeenCalledOnce()
    expect(view.cards[0].read()).toEqual(['星 0', '星 0'])
  } finally {
    timer.mockRestore()
  }
})

test.each(['list', 'timeline'])(
  'F50-AC303: Given a translated %s, When cards approach and arrive while originals are selected, Then only missing titles are requested on return and all can return to original again',
  async (mode) => {
    const view = setup([10, 2000])
    const [first, distant] = view.cards
    view.start(mode === 'timeline')
    vi.advanceTimersByTime(0)
    await view.finish([success])
    expect(first.dataset).toHaveProperty('titleTranslated', '')

    view.state('original')
    expect(first.read()).toEqual([first.title, first.title])
    expect(first.dataset).not.toHaveProperty('titleTranslated')
    distant.top = 20
    view.intersect()
    view.cards.push(cardAt(30, 2))
    view.removed()
    vi.advanceTimersByTime(0)
    expect(view.send).toHaveBeenCalledOnce()

    view.state('auto-seen')
    expect(first.read()).toEqual(['<Stars>', '<Stars>'])
    expect(first.dataset).toHaveProperty('titleTranslated', '')
    vi.advanceTimersByTime(0)
    expect(view.send).toHaveBeenCalledTimes(2)
    expect(view.body(1).items).toEqual([
      { handle: 'alice', slug: '1', title: '星 1' },
      { handle: 'alice', slug: '2', title: '星 2' },
    ])
    await view.finish([success, success], 1)
    for (const card of view.cards)
      expect(card.read()).toEqual(['<Stars>', '<Stars>'])

    view.state('original')
    for (const card of view.cards) {
      expect(card.read()).toEqual([card.title, card.title])
      expect(card.dataset).not.toHaveProperty('titleTranslated')
    }
  },
)
