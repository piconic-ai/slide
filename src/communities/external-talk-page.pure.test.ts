import { expect, it } from 'vitest'
import { externalAddEntry } from './external-talk-page'

const base = { meetingUrl: 'm', returnTo: '/r', fromGathered: false }

it('Given no entry, when building the entry, then it returns the destination, label and appearance', () => {
  expect(externalAddEntry(1, 'ja', undefined)).toEqual({
    href: '/communities/1/external-talks/new',
    label: 'スライドを足す',
    appearance: 'button',
  })
})

it('Given meeting and return path, when building the entry, then it returns the destination, label and appearance', () => {
  expect(externalAddEntry(1, 'en', base)).toEqual({
    href: '/communities/1/external-talks/new?meetingUrl=m&returnTo=%2Fr',
    label: 'Add a slide',
    appearance: 'button',
  })
})

it('Given gathered meeting, when building the entry, then it returns the destination, label and appearance', () => {
  expect(externalAddEntry(1, 'ja', { ...base, fromGathered: true })).toEqual({
    href: '/communities/1/external-talks/new?meetingUrl=m&from=gathered&returnTo=%2Fr',
    label: 'スライドを足す',
    appearance: 'button',
  })
})

it('Given text appearance, when building the entry, then it returns the destination, label and appearance', () => {
  expect(externalAddEntry(1, 'en', { ...base, appearance: 'text' })).toEqual({
    href: '/communities/1/external-talks/new?meetingUrl=m&returnTo=%2Fr',
    label: 'Add a slide',
    appearance: 'text',
  })
})

it('Given community name with HTML characters, when building the entry, then it returns the destination, label and appearance', () => {
  expect(
    externalAddEntry(1, 'en', { ...base, communityName: 'A & <"B">' }),
  ).toEqual({
    href: '/communities/1/external-talks/new?meetingUrl=m&returnTo=%2Fr',
    label: 'Add a slide (A & <"B">)',
    appearance: 'button',
  })
})

it('Given empty name and query values, when building the entry, then it returns the destination, label and appearance', () => {
  expect(
    externalAddEntry(1, 'ja', {
      ...base,
      communityName: '',
      meetingUrl: '',
      returnTo: '',
    }),
  ).toEqual({
    href: '/communities/1/external-talks/new?meetingUrl=&returnTo=',
    label: 'スライドを足す',
    appearance: 'button',
  })
})

it('Given reserved and Japanese characters, when building the entry, then it returns the destination, label and appearance', () => {
  expect(
    externalAddEntry(1, 'en', {
      ...base,
      meetingUrl: 'https://m/?q=日 &x=#',
      returnTo: '/日 ?x=1&y=#',
    }),
  ).toEqual({
    href: '/communities/1/external-talks/new?meetingUrl=https%3A%2F%2Fm%2F%3Fq%3D%E6%97%A5+%26x%3D%23&returnTo=%2F%E6%97%A5+%3Fx%3D1%26y%3D%23',
    label: 'Add a slide',
    appearance: 'button',
  })
})
