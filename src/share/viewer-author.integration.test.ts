import { expect, test } from 'vitest'
import { viewerEvent, viewerPresenter } from './viewer-author'

const flat = (value: unknown) =>
  String(value).replace(/\s+/g, ' ').replace(/ >/g, '>').replace(/ </g, '<')
const night = {
  name: 'Kanagawa.pm #3',
  href: '/link/connpass.com/event/410601',
  to: 'page',
} as const

test('F24-AC57: Given an event, When it is drawn under a name in either language, Then what it is comes before its name for who hears the page', () => {
  expect(flat(viewerEvent(night, 'ja'))).toBe(
    '<a class="author-event" href="/link/connpass.com/event/410601" title="Kanagawa.pm #3"><span class="visually-hidden">発表したイベント</span><span>Kanagawa.pm #3</span></a>',
  )
  // A space keeps the two apart where they are read out.
  expect(String(viewerEvent(night, 'en'))).toContain('>Presented at </span>')
})

test('F24-AC57, F27-AC53: Given an event that has no page yet, When it is drawn, Then its address is asked about first', () => {
  const site = { ...night, href: 'https://connpass.com/event/1/', to: 'site' }
  expect(flat(viewerEvent(site as typeof night, 'ja'))).toContain(
    'rel="noopener nofollow ugc" data-link-check="" aria-haspopup="dialog"',
  )
})

test('F24-AC57: Given a name with markup, When it is drawn, Then it is written as text', () => {
  const html = flat(viewerEvent({ ...night, name: '<b>"pm"</b>' }, 'ja'))
  expect(html).not.toContain('<b>')
  expect(html).toContain('&lt;b&gt;')
})

test('F45-AC64: Given slides that are listed with a presenter or without one, When who and where are drawn, Then what is not known takes no place', () => {
  const event = viewerEvent(night, 'ja')
  const both = flat(viewerPresenter('いずみ', event))
  expect(both).toContain('aria-hidden="true">い</span><span>いずみ</span>')
  expect(both.indexOf('author-event')).toBeGreaterThan(both.indexOf('いずみ'))
  const nameless = flat(viewerPresenter('', event))
  expect(nameless).toContain('author-event')
  expect(nameless).not.toContain('author-face')
  expect(viewerPresenter('', null)).toBeFalsy()
})

test('F50-AC313: Given an event that its reader is shown by another name, When it is drawn, Then the tip over it has that name too, and both have its own beside', () => {
  const shown = { ...night, name: 'Shimokita #3', original: 'しもきた #3' }
  expect(flat(viewerEvent(shown, 'en'))).toBe(
    '<a class="author-event" href="/link/connpass.com/event/410601" title="Shimokita #3" data-own-label="しもきた #3"><span class="visually-hidden">Presented at</span><span data-own-words="しもきた #3">Shimokita #3</span></a>',
  )
})
