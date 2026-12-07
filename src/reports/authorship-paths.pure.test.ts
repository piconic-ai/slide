import { describe, expect, it } from 'vitest'
import { checkOutcomePath, parseCheckResult } from './authorship-paths'

describe('checkOutcomePath', () => {
  it.each([
    [
      { kind: 'switched', slug: 'external-1' },
      '/my/slides/external-1?authorship=verified',
    ],
    [{ kind: 'missing' }, '/reports/authorship/doc-1?result=missing'],
    [
      { kind: 'wait', availableAt: 100 },
      '/reports/authorship/doc-1?result=wait',
    ],
    [{ kind: 'unavailable' }, '/reports/authorship/doc-1'],
    [
      { kind: 'refused', registration: { kind: 'daily_starts_exceeded' } },
      '/reports/authorship/doc-1?result=daily_starts_exceeded',
    ],
    [
      {
        kind: 'refused',
        registration: { kind: 'new_author_limit', availableAt: 1764212640 },
      },
      '/reports/authorship/doc-1?result=new_author_limit&available=1764212640',
    ],
    [
      {
        kind: 'refused',
        registration: { kind: 'new_author_limit', availableAt: null },
      },
      '/reports/authorship/doc-1?result=new_author_limit',
    ],
    [
      { kind: 'refused', registration: { kind: 'url_not_public' } },
      '/reports/authorship/doc-1?result=url_not_public',
    ],
  ] as const)(
    'F47-AC54, F47-AC55, F47-AC56: Given the outcome %j, When the claimant is sent on, Then they go to %s',
    (outcome, path) => {
      expect(checkOutcomePath('doc-1', outcome)).toBe(path)
    },
  )
})

describe('parseCheckResult', () => {
  it.each([
    ['missing', undefined, { kind: 'missing' }],
    ['wait', '5', { kind: 'wait' }],
    [
      'daily_starts_exceeded',
      undefined,
      { kind: 'refused', reason: 'daily_starts_exceeded' },
    ],
    [
      'new_author_limit',
      '1764212640',
      { kind: 'refused', reason: 'new_author_limit', availableAt: 1764212640 },
    ],
    [
      'new_author_limit',
      'soon',
      { kind: 'refused', reason: 'new_author_limit' },
    ],
    [undefined, undefined, null],
    ['', undefined, null],
    ['switched', undefined, null],
    ['claimed', undefined, null],
    ['not_allowed', undefined, null],
    ['<script>', undefined, null],
  ])(
    'Given result %j and available %j in the address, When they are read, Then the result is %j',
    (result, available, expected) => {
      expect(parseCheckResult(result, available)).toEqual(expected)
    },
  )
})
