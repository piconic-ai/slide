import { expect, test } from 'vitest'
import { eventAndLinks, type ViewerEvent } from './viewer-event'
import type { ViewerLink } from './viewer-parts-store'

const event = (id: number, named: Partial<ViewerEvent> = {}): ViewerEvent => ({
  id,
  service: 'connpass',
  ref: String(id),
  host: 'connpass.com',
  url: `https://connpass.com/event/${id}`,
  name: null,
  firstTitle: null,
  community: null,
  ...named,
})
const linkTo = (eventId: number, more: Partial<ViewerLink> = {}) =>
  ({
    id: 'to-' + eventId,
    kind: 'event',
    eventId,
    url: `https://perl.connpass.com/event/${eventId}/`,
    href: `https://perl.connpass.com/event/${eventId}/`,
    title: null,
    pagePath: `/link/connpass.com/event/${eventId}`,
    ...more,
  }) as ViewerLink
const article = {
  id: 'article',
  kind: 'article',
  url: 'https://notes.example/a',
  href: 'https://notes.example/a',
  title: 'Notes',
} as const

test('F24-AC57: Given an event, When it is named, Then it has the heading of its page, else the title of the link, else the service, and leads to the page', () => {
  const nameOf = (named: Partial<ViewerEvent>, title: string | null) =>
    eventAndLinks([linkTo(1, { title })], [event(1, named)]).event
  expect(nameOf({ name: 'Kept', firstTitle: 'First' }, 'Mine')).toEqual({
    name: 'Kept',
    to: 'page',
    href: '/link/connpass.com/event/1',
  })
  expect(nameOf({ firstTitle: 'First' }, 'Mine')?.name).toBe('First')
  expect(nameOf({}, 'Mine')?.name).toBe('Mine')
  expect(nameOf({}, null)?.name).toBe('connpass')
})

test('F24-AC57: Given an event that has no page yet, When it is named, Then it leads to where the link does', () => {
  const link = linkTo(1, { title: 'Mine', pagePath: undefined })
  expect(eventAndLinks([link], [event(1)]).event).toEqual({
    name: 'Mine',
    to: 'site',
    href: link.href,
  })
})

test('F24-AC58, F27-AC93: Given several events, When the first is named, Then every link to it is gone from the others, which keep their order', () => {
  const links = [linkTo(2), article, linkTo(1), linkTo(2, { id: 'again' })]
  const named = eventAndLinks(links, [event(2), event(1)])
  expect(named.event?.href).toBe('/link/connpass.com/event/2')
  expect(named.links).toEqual([article, linkTo(1)])
})

test('F24-AC57: Given no event, When the links are looked at, Then there is none, and they are all left', () => {
  expect(eventAndLinks([article], [])).toEqual({
    event: null,
    links: [article],
  })
})
