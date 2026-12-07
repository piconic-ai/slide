import { describe, expect, test } from 'vitest'
import {
  confirmsDeletion,
  deletionConfirmationOf,
} from './deletion-confirmation'

const SOURCE =
  'https://speakerdeck.com/kfly8/perlnosheng-kinokori-yapc-fukuoka-2025'
const SHOWN = 'speakerdeck.com/kfly8/perlnosheng-kinokori-yapc-fukuoka-2025'
const SLUG = 'external-0b6f1c9e-2d1a-4c55-9a8e-3f3b6f7d2a10'

const external = deletionConfirmationOf(SLUG, SOURCE)
const hosted = deletionConfirmationOf('talk', null)

describe('the value an external slide asks for', () => {
  test('F47-AC44: Given an external slide, When its deletion is confirmed, Then the label shows the share URL after /@handle/', () => {
    expect(external.shown).toBe(SHOWN)
  })

  test('F47-AC44: Given a source with a query, When its deletion is confirmed, Then the query stays in the value, as in the share URL', () => {
    expect(
      deletionConfirmationOf(SLUG, 'https://example.org/a%2Fb?lang=en').shown,
    ).toBe('example.org/a%2Fb?lang=en')
  })
})

describe('what deletes an external slide', () => {
  test.each([
    ['the shown value', SHOWN, true],
    ['the shown value with https://', `https://${SOURCE.slice(8)}`, true],
    ['the value with surrounding spaces', `  ${SHOWN}\n`, true],
    ['https:// with surrounding spaces', ` ${SOURCE} `, true],
    ['the old URL name', SLUG, false],
    ['empty', '', false],
    ['spaces only', '   ', false],
    ['another deck of the same person', 'speakerdeck.com/kfly8/other', false],
    ['http:// instead of https://', `http://${SHOWN}`, false],
    ['https:// twice', `https://${SOURCE}`, false],
    ['a trailing slash', `${SHOWN}/`, false],
    ['other letter case', SHOWN.toUpperCase(), false],
    ['the full share URL', `https://slide.example/@kfly8/${SHOWN}`, false],
  ])(
    'F47-AC44: Given %s, When it is typed into the field, Then deleting is %s',
    (_, typed, expected) => {
      expect(confirmsDeletion(external, typed)).toBe(expected)
    },
  )
})

describe('what deletes an uploaded slide', () => {
  test.each([
    ['the URL name', 'talk', true],
    ['the URL name with surrounding spaces', ' talk ', true],
    ['another name', 'tlak', false],
    ['empty', '', false],
    ['the URL name with https://', 'https://talk', false],
  ])(
    'F22-AC45: Given %s, When it is typed into the field, Then deleting is %s',
    (_, typed, expected) => {
      expect(hosted.shown).toBe('talk')
      expect(confirmsDeletion(hosted, typed)).toBe(expected)
    },
  )
})
