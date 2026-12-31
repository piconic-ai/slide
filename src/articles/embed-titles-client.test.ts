import { DomUtils, parseDocument } from 'htmlparser2'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Lang } from '../site/i18n'
import {
  READING_TRANSLATION_STATE_EVENT,
  TRANSLATED_AROUND_EVENT,
} from '../share/viewer-translation-events'
import { watchEmbedTitles } from './embed-titles-client'
import { renderArticle, type Embed, type TitleFor } from './markdown'

type Node = Extract<
  ReturnType<typeof parseDocument>['children'][number],
  { attribs: unknown }
>
const elements = (nodes: Parameters<typeof DomUtils.findAll>[1]) =>
  DomUtils.findAll(() => true, nodes) as Node[]

/** As much of an element as the code uses, over what the service has written. */
class Shown {
  constructor(readonly node: Node) {}
  getAttribute = (name: string) => this.node.attribs[name] ?? null
  setAttribute(name: string, value: string) {
    this.node.attribs[name] = value
  }
  removeAttribute(name: string) {
    delete this.node.attribs[name]
  }
  get textContent() {
    return DomUtils.textContent(this.node)
  }
  set textContent(text: string) {
    const said = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    this.node.children = parseDocument(said).children
  }
  querySelector(selector: string) {
    const name = selector.slice(1)
    const found = elements(this.node.children).find(
      ({ attribs }) => attribs.class === name,
    )
    return found ? new Shown(found) : null
  }
  cloneNode() {
    const [node] = elements(
      parseDocument(DomUtils.getOuterHTML(this.node)).children,
    )
    return new Shown(node!)
  }
  replaceWith({ node }: Shown) {
    DomUtils.replaceElement(this.node, node)
  }
}

const title = 'A & “B” <話>'
const caps = { maxSentences: 9, maxSentenceChars: 99, maxTotalChars: 99 }
let come: (near: readonly Shown[]) => void
let comeLate: () => () => void
let send: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('window', new EventTarget())
  come = () => {
    throw new Error('Nothing is watched')
  }
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      watched = new Set<unknown>()
      constructor(tell: (entries: unknown[]) => void) {
        come = (near) =>
          tell(
            [...this.watched].map((target) => ({
              target,
              isIntersecting: near.includes(target as Shown),
            })),
          )
        const seen = () =>
          [...this.watched].map((target) => ({ target, isIntersecting: true }))
        // What a browser has seen it tells later, whatever happens meanwhile.
        comeLate = () => {
          const entries = seen()
          return () => tell(entries)
        }
      }
      observe = (one: unknown) => this.watched.add(one)
      unobserve = (one: unknown) => this.watched.delete(one)
      disconnect = () => this.watched.clear()
    },
  )
  send = vi.fn(async (_url: string, { body }: RequestInit) =>
    Response.json({
      results: JSON.parse(body as string).items.map(
        ({ slug }: { slug: string }) =>
          slug === 'talk'
            ? { translated: true, texts: ['$& Title'] }
            : { translated: false },
      ),
    }),
  )
  vi.stubGlobal('fetch', send)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** Two pages of a talk and one of another, whose titles are as said. */
function write(lang: Lang, of: (slug: string) => TitleFor) {
  const url = (path: string) => 'https://slide.example/@owner/' + path
  const embed = (slug: string): Embed => ({
    kind: 'other',
    imageUrl: '/covers/version/3.jpg',
    // The name of an author may hold the title.
    author: `『${title}』の“${title}”`,
    title,
    titleFor: of(slug),
  })
  return renderArticle(['talk/3', 'talk/5', 'else/1'].map(url).join('\n\n'), {
    origin: 'https://slide.example',
    embeds: new Map([
      ['owner/talk/3', embed('talk')],
      ['owner/talk/5', embed('talk')],
      ['owner/else/1', embed('else')],
    ]),
    lang,
  })
}
const asked = (slug: string): TitleFor => ({
  kind: 'asked',
  handle: 'owner',
  slug,
})

function open(lang: Lang) {
  const document = parseDocument(write(lang, asked))
  const embeds = elements(document.children)
    .filter(({ attribs }) => attribs.class === 'article-embed')
    .map((node) => new Shown(node))
  const page = Object.assign(new EventTarget(), {
    querySelector: () => null,
    querySelectorAll: () =>
      embeds.filter((embed) => embed.getAttribute('data-translation-slug')),
  })
  const around = vi.fn()
  page.addEventListener(TRANSLATED_AROUND_EVENT, around)
  const stop = watchEmbedTitles(page as unknown as Element, {
    target: lang,
    caps,
  })
  return {
    embeds,
    around,
    stop,
    html: () => DomUtils.getOuterHTML(document),
    choose: (kind: string) =>
      page.dispatchEvent(
        new CustomEvent(READING_TRANSLATION_STATE_EVENT, { detail: { kind } }),
      ),
  }
}
/** Whatever was asked for is answered. */
const settled = () => vi.advanceTimersByTimeAsync(0)
const items = () =>
  send.mock.calls.map(([, { body }]) =>
    JSON.parse(body).items.map(({ slug }: { slug: string }) => slug),
  )

test.each(['ja', 'en'] as const)(
  'F50-AC320: Given pages of other slides whose titles are not kept, read in %s, When a reader comes near, Then each title is asked for once, and written as the service writes a kept one',
  async (lang) => {
    const page = open(lang)
    expect(page.html()).toContain('data-translation-slug="talk"')
    come([])
    await settled()
    expect(send).not.toHaveBeenCalled()
    // Near one page of a talk, its title is asked for all of them.
    come([page.embeds[1]!])
    await settled()
    come(page.embeds)
    await settled()
    expect(items()).toEqual([['talk'], ['else']])
    const same = (html: string) => DomUtils.getOuterHTML(parseDocument(html))
    expect(page.html()).toBe(
      same(
        write(lang, (slug) =>
          slug === 'talk' ? { kind: 'kept', text: '$& Title' } : asked(slug),
        ),
      ),
    )
    // The mark that leads back is told so.
    expect(page.around).toHaveBeenCalled()
  },
)

test('F50-AC320, F50-AC303: Given a reader who wants the original, When they come near the pages, Then no title is asked for, and it is once they want the translation again', async () => {
  const page = open('en')
  const tell = comeLate()
  page.choose('original')
  tell()
  await settled()
  expect(send).not.toHaveBeenCalled()
  page.choose('auto-unseen')
  come(page.embeds)
  await settled()
  expect(items()).toEqual([['talk', 'else']])
  // Whatever the answer was, it is there.
  page.choose('original')
  page.choose('auto-seen')
  come(page.embeds)
  await settled()
  expect(items()).toEqual([['talk', 'else']])
})

/** The next request is answered when told, even if it was given up by then. */
function hold() {
  const reply = Promise.withResolvers<Response>()
  send.mockReturnValueOnce(reply.promise)
  return (text: string) =>
    reply.resolve(
      Response.json({ results: [{ translated: true, texts: [text] }] }),
    )
}
const known = (page: ReturnType<typeof open>, text: string) =>
  page.html().split(text).length - 1

test.each([
  [
    'the reader wants the original and the translation again',
    (page: ReturnType<typeof open>) => {
      page.choose('original')
      page.choose('auto-unseen')
    },
  ],
  [
    'the reader leaves the page, and comes back to it as it was',
    () => {
      window.dispatchEvent(new Event('pagehide'))
      window.dispatchEvent(new Event('pageshow'))
    },
  ],
])(
  'F50-AC320, F50-AC303: Given a title that is asked for, When %s before the answer is there, Then the first request is given up, and the title comes with the next',
  async (_, leaveAndReturn) => {
    const answer = hold()
    const page = open('en')
    come([page.embeds[0]!])
    leaveAndReturn(page)
    expect(send.mock.calls[0]![1].signal.aborted).toBe(true)
    answer('Late')
    await settled()
    come(page.embeds)
    await settled()
    expect(items().map((slugs) => slugs.toSorted())).toEqual([
      ['talk'],
      ['else', 'talk'],
    ])
    expect(known(page, 'Late')).toBe(0)
    // In the caption, the label and the face of both pages of the talk.
    expect(known(page, '$&amp; Title')).toBe(6)
  },
)

test('F50-AC320: Given an answer that fails, or comes after the page is left, When it is there, Then the titles stay as they are, and are not asked for again', async () => {
  const before = open('en').html()
  send.mockRejectedValueOnce(new Error('No connection'))
  const failed = open('en')
  come(failed.embeds)
  await settled()
  failed.choose('original')
  failed.choose('auto-unseen')
  come(failed.embeds)
  await settled()
  expect(send).toHaveBeenCalledTimes(1)
  expect(failed.html()).toBe(before)
  const answer = hold()
  const left = open('en')
  come([left.embeds[0]!])
  left.stop()
  answer('Late')
  window.dispatchEvent(new Event('pageshow'))
  await settled()
  expect(left.html()).toBe(before)
  expect(left.around).not.toHaveBeenCalled()
})
