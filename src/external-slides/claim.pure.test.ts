import { expect, test } from 'vitest'
import { claimOutcome } from './claim'

test('F47-AC45, F47-AC47: Given no registration of the material, When its listing is shown, Then the organizer row answers', () => {
  expect(claimOutcome(null)).toBe('organizer')
})

test.each([
  ['a draft', { published: false, listable: true }],
  ['a paused slide', { published: false, listable: true }],
  ['a draft of a suspended author', { published: false, listable: false }],
])(
  'F47-AC45, F47-AC47: Given %s registered by an author, When its listing is shown, Then the organizer row answers',
  (_state, claim) => {
    expect(claimOutcome(claim)).toBe('organizer')
  },
)

test('F47-AC20: Given a published registration, When its listing is shown, Then the author slide replaces the organizer row', () => {
  expect(claimOutcome({ published: true, listable: true })).toBe('author')
})

test('F47-AC20: Given a published registration the reader may not see, When its listing is shown, Then neither the slide nor the organizer row answers', () => {
  expect(claimOutcome({ published: true, listable: false })).toBe('withheld')
})

test('F47-AC22: Given a deleted registration, which releases the claim, When its listing is shown, Then the organizer row answers again', () => {
  expect(claimOutcome(null)).toBe('organizer')
})
