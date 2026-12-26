import { DomUtils, parseDocument } from 'htmlparser2'

type Nodes = ReturnType<typeof parseDocument>['children']

const hasClass = (name: string) => (el: { attribs: Record<string, string> }) =>
  (el.attribs.class ?? '').split(' ').includes(name)
const wordsOf = (node: Parameters<typeof DomUtils.textContent>[0]) =>
  DomUtils.textContent(node).replace(/\s+/gu, ' ').trim()
const linksIn = (nodes: Nodes) =>
  DomUtils.findAll(({ name }) => name === 'a', nodes).map((link) => ({
    ...link.attribs,
    text: wordsOf(link),
    href: link.attribs.href,
  }))

/** What the page of a gathering says over its slides (F45-AC52, F45-AC55 to F45-AC57). */
export function gatheringHead(html: string) {
  const { children } = parseDocument(html)
  const heading = DomUtils.findOne(({ name }) => name === 'h1', children)
  const line = DomUtils.findOne(hasClass('gathering-line'), children)
  const [whose, ways] = ['p', 'div'].map(
    (tag) =>
      line?.children.filter((node) => 'name' in node && node.name === tag) ??
      [],
  )
  return {
    heading: heading && wordsOf(heading),
    /** The community it is in, or what stands in its place. */
    whose: wordsOf(whose ?? []),
    community: linksIn(whose ?? [])[0]?.href ?? null,
    /** The ways on, at the other end of the line. */
    ways: linksIn(ways ?? []),
  }
}

/** Every word on the page of a gathering, in order. */
export const gatheringWords = (html: string) => {
  const page = DomUtils.findOne(
    hasClass('gathering'),
    parseDocument(html).children,
  )
  return page && wordsOf(page)
}

/** The slides of the list of a gathering, in order (F45-AC53, F45-AC58). */
export function gatheringSlides(html: string) {
  const { children } = parseDocument(html)
  const list = DomUtils.findOne(hasClass('slide-list'), children)
  return DomUtils.findAll(
    ({ name }) => name === 'li',
    list?.children ?? [],
  ).map((item) => {
    const cover = DomUtils.findOne(hasClass('card-cover'), item.children)
    const image = DomUtils.findOne(
      ({ attribs }) => 'data-cover' in attribs,
      item.children,
    )
    const by = DomUtils.findOne(hasClass('slide-by'), item.children)
    const menu = DomUtils.findOne(hasClass('menu-items'), item.children)
    return {
      name: cover?.attribs['aria-label'],
      href: cover?.attribs.href,
      colours: cover?.attribs['data-colours'],
      cover: image?.attribs.src ?? null,
      by: by && { name: wordsOf(by), href: by.attribs.href ?? null },
      /** What its "⋯" holds; null without one. */
      menu:
        menu &&
        linksIn(menu.children).map(({ text, href }) => ({ text, href })),
    }
  })
}
