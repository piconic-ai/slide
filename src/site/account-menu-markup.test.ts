import { withoutBfMarks } from './test-bf-marks'
import { DomUtils, parseDocument } from 'htmlparser2'
import { expect, test } from 'vitest'
import { serviceHeader } from './service-header'
import { accountText } from './account-text'
import { langChoices } from './lang-choices'

test.each(['ja', 'en'] as const)(
  'F03-AC277, F03-AC278: Given a fresh %s document, When it is read, Then its header is the same each time and says of nobody that they are here, holds the way in and the menu without a form, and offers the way in without scripts',
  (lang) => {
    const url = new URL('https://example.test/')
    const header = withoutBfMarks(serviceHeader(lang, url).toString())
    expect(header).toBe(withoutBfMarks(serviceHeader(lang, url).toString()))
    const root = parseDocument(header)
    const t = accountText[lang]
    const fallback = DomUtils.getElementsByTagName('noscript', root)[0]!
    const [link] = DomUtils.getElementsByTagName('a', fallback)
    expect(link?.attribs.href).toBe('/login')
    expect(DomUtils.textContent(link!)).toBe(t.signIn)
    const area = DomUtils.findOne(
      (element) => Object.hasOwn(element.attribs, 'data-account-menu'),
      root.children,
    )!
    expect(area.attribs).not.toHaveProperty('data-who')
    expect(
      DomUtils.getElementsByTagName('a', area).map((link) => [
        link.attribs.href,
        DomUtils.textContent(link) || link.attribs['aria-label'],
      ]),
    ).toEqual([
      ['/login?to=top', t.signIn],
      ['/notifications', t.notifications],
      // Whose it is, this browser tells.
      [undefined, t.profile],
      ['/my/slides', t.decks],
      ['/my/communities', t.communities],
      ['/my/activity', t.activity],
      ['/settings', t.settings],
      ...langChoices(lang, url).flatMap((choice) =>
        choice.current ? [] : [[choice.href, choice.name]],
      ),
    ])
    expect(DomUtils.getElementsByTagName('form', area)).toEqual([])
    const [picture] = DomUtils.getElementsByTagName('img', area)
    expect(picture?.attribs).not.toHaveProperty('src')
    const [icon] = DomUtils.getElementsByTagName('summary', area)
    expect(icon?.attribs['aria-label']).toBe(t.menu)
    expect(icon?.attribs).not.toHaveProperty('title')
  },
)

test('F03-AC279: Given a service header, When the account menu is read, Then it ends with settings followed by the language row', () => {
  const url = new URL('https://example.test/')
  const root = parseDocument(
    withoutBfMarks(serviceHeader('ja', url).toString()),
  )
  const account = DomUtils.findOne(
    (element) => Object.hasOwn(element.attribs, 'data-account-menu'),
    root.children,
  )!
  const items = DomUtils.findOne(
    (element) => element.attribs.class === 'menu-items',
    account.children,
  )!
  const tail = DomUtils.getElementsByTagName('*', items.children, false).at(-1)!
  expect(tail.attribs.class).toBe('menu-tail')
  expect(
    DomUtils.getElementsByTagName('*', tail.children, false).map(
      (child) => child.attribs.href ?? child.attribs.class,
    ),
  ).toEqual(['/settings', 'language-row'])
})
