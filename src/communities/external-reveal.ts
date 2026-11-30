import { Parser } from 'htmlparser2'

type Container = 'reveal' | 'slides' | 'other' | 'inert'
const inert = new Set([
  'template',
  'noscript',
  'iframe',
  'textarea',
  'xmp',
  'svg',
  'math',
])

/** Recognize reveal.js's slide structure in the bounded HTML prefix from discovery. */
export function revealPresentation(html: string) {
  const stack: Container[] = []
  let found = false
  new Parser({
    onopentag(name, attributes) {
      const parent = stack.at(-1)
      if (parent === 'inert' || inert.has(name)) {
        stack.push('inert')
        return
      }
      if (parent === 'slides' && name === 'section') found = true
      const classes = attributes.class?.split(/\s+/u)
      if (parent === 'reveal' && classes?.includes('slides'))
        stack.push('slides')
      else if (classes?.includes('reveal')) stack.push('reveal')
      else stack.push('other')
    },
    onclosetag() {
      stack.pop()
    },
  }).end(html)
  return found
}
