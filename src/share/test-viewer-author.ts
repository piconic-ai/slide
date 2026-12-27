import { DomUtils, parseDocument } from 'htmlparser2'

/** The author of a page of slides, with all that stands on their disc. */
export function viewerAuthorIn(html: string) {
  const block = DomUtils.findOne(
    (element) => element.attribs.class === 'viewer-author',
    parseDocument(html).children,
  )
  return block ? DomUtils.getOuterHTML(block, { encodeEntities: 'utf8' }) : ''
}

/** The "+" on their face as the page has it, null where there is none. */
export function viewerFollowIn(html: string) {
  const link = DomUtils.findOne(
    (element) => element.name === 'a' && element.attribs.class === 'plus',
    parseDocument(viewerAuthorIn(html)).children,
  )
  if (!link) return null
  const { href, 'aria-label': label, 'aria-pressed': pressed } = link.attribs
  const face = link.parent as typeof link
  return { href, label, pressed, hidden: 'hidden' in face.attribs }
}
