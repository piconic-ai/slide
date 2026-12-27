import { withoutBfMarks } from './test-bf-marks'
import { DomUtils, parseDocument } from 'htmlparser2'
import { expect, test } from 'vitest'
import { serviceHeader } from './service-header'
import { accountText } from './account-text'

test.each(['ja', 'en'] as const)(
  'Given a fresh %s document, the shared header has stable public markup and a sign-in link with scripts disabled',
  (lang) => {
    const url = new URL('https://example.test/')
    const header = withoutBfMarks(serviceHeader(lang, url).toString())
    expect(header).toBe(withoutBfMarks(serviceHeader(lang, url).toString()))
    const root = parseDocument(header)
    const fallback = DomUtils.getElementsByTagName('noscript', root)[0]!
    const [link] = DomUtils.getElementsByTagName('a', fallback)
    expect(link?.attribs.href).toBe('/login')
    expect(DomUtils.textContent(link!)).toBe(accountText[lang].signIn)
    const area = DomUtils.findOne(
      (element) => Object.hasOwn(element.attribs, 'data-account-menu'),
      root.children,
    )
    expect(area).toBeTruthy()
    expect(DomUtils.textContent(area!).trim()).toBe('')
    expect(DomUtils.getElementsByTagName('a', area!)).toHaveLength(0)
  },
)
