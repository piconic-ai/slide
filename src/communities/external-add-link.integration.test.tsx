/** @jsxImportSource hono/jsx */
import { expect, it } from 'vitest'
import { ExternalAddLink } from '@/components/ExternalAddLink'
import { withoutBfMarks } from '../site/test-bf-marks'
import { externalAddEntry } from './external-talk-page'

const base = { meetingUrl: 'm', returnTo: '/r', fromGathered: false }

it('Given no entry, when rendered, then the anchor preserves its markup', () => {
  const html = String(
    <ExternalAddLink {...externalAddEntry(1, 'ja', undefined)} />,
  )
  expect(withoutBfMarks(html)).toBe(
    '<a class="button-secondary" href="/communities/1/external-talks/new">スライドを足す</a>',
  )
})

it('Given meeting and return path, when rendered, then the anchor preserves its markup', () => {
  const html = String(<ExternalAddLink {...externalAddEntry(1, 'en', base)} />)
  expect(withoutBfMarks(html)).toBe(
    '<a class="button-secondary" href="/communities/1/external-talks/new?meetingUrl=m&amp;returnTo=%2Fr">Add a slide</a>',
  )
})

it('Given gathered meeting, when rendered, then the anchor preserves its markup', () => {
  const html = String(
    <ExternalAddLink
      {...externalAddEntry(1, 'ja', { ...base, fromGathered: true })}
    />,
  )
  expect(withoutBfMarks(html)).toBe(
    '<a class="button-secondary" href="/communities/1/external-talks/new?meetingUrl=m&amp;from=gathered&amp;returnTo=%2Fr">スライドを足す</a>',
  )
})

it('Given text appearance, when rendered, then the anchor preserves its markup', () => {
  const html = String(
    <ExternalAddLink
      {...externalAddEntry(1, 'en', { ...base, appearance: 'text' })}
    />,
  )
  expect(withoutBfMarks(html)).toBe(
    '<a class="community-add-external" href="/communities/1/external-talks/new?meetingUrl=m&amp;returnTo=%2Fr">Add a slide</a>',
  )
})

it('Given community name with HTML characters, when rendered, then the anchor preserves its markup', () => {
  const html = String(
    <ExternalAddLink
      {...externalAddEntry(1, 'en', { ...base, communityName: 'A & <"B">' })}
    />,
  )
  expect(withoutBfMarks(html)).toBe(
    '<a class="button-secondary" href="/communities/1/external-talks/new?meetingUrl=m&amp;returnTo=%2Fr">Add a slide (A &amp; &lt;&quot;B&quot;&gt;)</a>',
  )
})

it('Given empty name and query values, when rendered, then the anchor preserves its markup', () => {
  const html = String(
    <ExternalAddLink
      {...externalAddEntry(1, 'ja', {
        ...base,
        communityName: '',
        meetingUrl: '',
        returnTo: '',
      })}
    />,
  )
  expect(withoutBfMarks(html)).toBe(
    '<a class="button-secondary" href="/communities/1/external-talks/new?meetingUrl=&amp;returnTo=">スライドを足す</a>',
  )
})

it('Given reserved and Japanese characters, when rendered, then the anchor preserves its markup', () => {
  const html = String(
    <ExternalAddLink
      {...externalAddEntry(1, 'en', {
        ...base,
        meetingUrl: 'https://m/?q=日 &x=#',
        returnTo: '/日 ?x=1&y=#',
      })}
    />,
  )
  expect(withoutBfMarks(html)).toBe(
    '<a class="button-secondary" href="/communities/1/external-talks/new?meetingUrl=https%3A%2F%2Fm%2F%3Fq%3D%E6%97%A5+%26x%3D%23&amp;returnTo=%2F%E6%97%A5+%3Fx%3D1%26y%3D%23">Add a slide</a>',
  )
})
