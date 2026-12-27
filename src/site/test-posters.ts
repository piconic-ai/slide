import { DomUtils, parseDocument } from 'htmlparser2'

const hasClass = (name: string) => (el: { attribs: Record<string, string> }) =>
  (el.attribs.class ?? '').split(' ').includes(name)
const wordsOf = (node: Parameters<typeof DomUtils.textContent>[0]) =>
  DomUtils.textContent(node).replace(/\s+/gu, ' ').trim()

/** The gatherings of a page as posters, in order (F44-AC37, F30-AC98, F31-AC20). */
export const postersOf = (html: string) =>
  DomUtils.findAll(hasClass('poster'), parseDocument(html).children).map(
    ({ children }) => {
      const name = DomUtils.findOne(hasClass('poster-name'), children)!
      const ways = DomUtils.findOne(hasClass('poster-ways'), children)
      return {
        name: wordsOf(name),
        href: DomUtils.getElementsByTagName('a', name)[0]?.attribs.href,
        slides: DomUtils.findAll(hasClass('slide'), children).map((slide) => ({
          name: slide.attribs['aria-label'],
          href: slide.attribs.href,
          cover:
            DomUtils.getElementsByTagName('img', slide)[0]?.attribs.src ?? null,
        })),
        /** What stands at the end of the line of the name, by how it is read out. */
        ways: DomUtils.findAll(
          (el) => 'aria-label' in el.attribs || hasClass('visually-hidden')(el),
          ways?.children ?? [],
        ).map((el) => el.attribs['aria-label'] ?? wordsOf(el)),
      }
    },
  )
