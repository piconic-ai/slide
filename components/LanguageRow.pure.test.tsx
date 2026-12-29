/** @jsxImportSource hono/jsx */
import { DomUtils, parseDocument } from 'htmlparser2'
import { expect, test } from 'vitest'
import { LanguageRow } from './LanguageRow'

const url = new URL('https://example.test/')

test('F03-AC279: Given a Japanese page, When the language row is rendered, Then it marks Japanese as current and links to other languages without opening a separate menu', () => {
  const root = parseDocument((<LanguageRow lang="ja" url={url} />).toString())
  const [row] = DomUtils.getElementsByTagName('div', root)
  expect(row?.attribs['bf-region']).toBe('language-row')
  const [details] = DomUtils.getElementsByTagName('details', root)
  expect(details!.attribs).not.toHaveProperty('data-menu')
  const [choices] = DomUtils.getElementsByTagName('ul', root)
  const [current] = DomUtils.getElementsByTagName('span', choices!)
  expect(current?.attribs).toMatchObject({ lang: 'ja', 'aria-current': 'true' })
  const links = DomUtils.getElementsByTagName('a', choices!)
  expect(links.map((link) => link.attribs.lang)).toContain('en')
  for (const link of links) {
    expect(link.attribs.lang).not.toBe('ja')
    expect(link.attribs.href).toContain(`?lang=${link.attribs.lang}`)
  }
})

test('F03-AC279: Given a page without routing, When the language row is rendered, Then it has no router region', () => {
  const row = <LanguageRow lang="en" url={url} routed={false} />
  expect(row.toString()).not.toContain('bf-region')
})
