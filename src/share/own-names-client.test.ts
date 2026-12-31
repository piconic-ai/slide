import { afterEach, expect, test, vi } from 'vitest'
import { widthDigits } from '../site/poster-shape'
import { watchOwnNames } from './own-names-client'
import {
  READING_TRANSLATION_STATE_EVENT,
  READING_TRANSLATION_SYNC_EVENT,
  TRANSLATION_ORIGINAL_EVENT,
} from './viewer-translation-events'

const NODE = { TEXT_NODE: 3, COMMENT_NODE: 8 }
vi.stubGlobal('Node', NODE)
afterEach(() => vi.clearAllMocks())

/** An element with attributes, as far as the script knows one. */
function element(given: Record<string, string>) {
  const attributes = new Map(Object.entries(given))
  return {
    dataset: {
      ownWords: given['data-own-words'],
      ownLabel: given['data-own-label'],
      ownWidth: given['data-own-width'],
    },
    getAttribute: (name: string) => attributes.get(name) ?? null,
    setAttribute: (name: string, value: string) =>
      void attributes.set(name, value),
    removeAttribute: (name: string) => void attributes.delete(name),
    attributes,
  }
}

/** A name in the language of its reader, in a large heading or in none. */
function name(shown: string, own: string, widths?: [number, number]) {
  const text = { nodeType: NODE.TEXT_NODE, data: shown }
  const digits = Object.entries(widths ? widthDigits(widths[0]) : {})
  const large =
    widths &&
    element({
      ...Object.fromEntries(
        digits.flatMap(([key, digit]) =>
          digit === undefined ? [] : [[key, String(digit)]],
        ),
      ),
      'data-own-width': String(widths[1]),
    })
  return {
    text,
    large,
    node: {
      ...element({ 'data-own-words': own }),
      // BarefootJS marks what it may write again.
      childNodes: [{ nodeType: NODE.COMMENT_NODE }, text],
      closest: () => large ?? null,
    },
  }
}

/** What has a name in a label that is not on the page itself. */
const button = (label: string, own: string, where = 'aria-label') => ({
  node: element({ [where]: label, 'data-own-label': own }),
})

type Named = ReturnType<typeof name> | ReturnType<typeof button>
const pageWith = (...names: Named[]) => setup(names)

function setup(
  names: Named[],
  /** Whether the reader wanted the original before the names were at work. */
  isOriginal = false,
) {
  let added = () => {}
  const disconnect = vi.fn()
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(callback: () => void) {
        added = callback
      }
      observe() {}
      disconnect = disconnect
    },
  )
  const page = Object.assign(new EventTarget(), {
    querySelector: () => null,
    querySelectorAll: () => names.map(({ node }) => node),
  })
  const choose = (kind: string) =>
    page.dispatchEvent(
      new CustomEvent(READING_TRANSLATION_STATE_EVENT, { detail: { kind } }),
    )
  if (isOriginal)
    page.addEventListener(READING_TRANSLATION_SYNC_EVENT, () =>
      choose('original'),
    )
  const stop = watchOwnNames(page as unknown as Element)
  return { page, names, choose, stop, disconnect, add: () => added() }
}

const digitsOf = ({ large }: ReturnType<typeof name>) =>
  ['data-tens', 'data-ones', 'data-tenths', 'data-hundredths'].map(
    (one) => large?.getAttribute(one) ?? null,
  )

test('F50-AC303: Given a large name and a small one in the language of their reader, When the page is wanted in its own words and then translated again, Then both turn, the large one with the size that goes with its words, and turn back', () => {
  const large = name('Shimokita LT Night', 'しもきた LT ナイト', [12.3, 7.05])
  const small = name('Shimokita', 'しもきた')
  const { choose, stop } = pageWith(large, small)
  const before = digitsOf(large)
  expect(before).toEqual(['1', '2', '3', null])
  choose('original')
  expect(large.text.data).toBe('しもきた LT ナイト')
  expect(digitsOf(large)).toEqual([null, '7', null, '5'])
  expect(small.text.data).toBe('しもきた')
  choose('auto-seen')
  expect(large.text.data).toBe('Shimokita LT Night')
  expect(digitsOf(large)).toEqual(before)
  expect(small.text.data).toBe('Shimokita')
  stop()
})

test('F50-AC312, F50-AC313: Given a button, an image and a tip that name a gathering, When the page is turned to its own words and back, Then they name it as the page does', () => {
  const places = ['aria-label', 'alt', 'title']
  const labels = places.map((where) =>
    button('Follow Shimokita', 'Follow しもきた', where),
  )
  const nowhere = button('Shimokita', 'しもきた', 'data-other')
  const { choose } = pageWith(name('Shimokita', 'しもきた'), ...labels, nowhere)
  const read = () => labels.map(({ node }, n) => node.getAttribute(places[n]!))
  choose('original')
  expect(read()).toEqual(Array(3).fill('Follow しもきた'))
  choose('auto-seen')
  expect(read()).toEqual(Array(3).fill('Follow Shimokita'))
})

test('F50-AC303: Given a page in its own words, When it is told so again and names are added, Then those turn as well, and all of them turn back once', () => {
  const first = name('Hakodate', '函館')
  const later = name('Kobe', '神戸')
  const { names, choose, add, stop, disconnect } = pageWith(first)
  choose('original')
  choose('original')
  names.push(later)
  add()
  expect([first.text.data, later.text.data]).toEqual(['函館', '神戸'])
  choose('auto-seen')
  expect([first.text.data, later.text.data]).toEqual(['Hakodate', 'Kobe'])
  expect(disconnect).toHaveBeenCalledOnce()
  stop()
  choose('original')
  expect(first.text.data).toBe('Hakodate')
})

test('F50-AC303: Given a reader who chose the original before the names of the page were at work, When they are, Then they are the page’s own, until the translation is chosen', () => {
  const only = name('Hakodate', '函館')
  const { choose } = setup([only], true)
  expect(only.text.data).toBe('函館')
  choose('auto-seen')
  expect(only.text.data).toBe('Hakodate')
})

test('F50-AC303: Given other news, or news that cannot be read, When the page gets it, Then its names stay', () => {
  const only = name('Hakodate', '函館')
  const { page, choose, stop } = pageWith(only)
  choose('something')
  page.dispatchEvent(new Event(READING_TRANSLATION_STATE_EVENT))
  page.dispatchEvent(new Event(TRANSLATION_ORIGINAL_EVENT))
  expect(only.text.data).toBe('Hakodate')
  stop()
})
