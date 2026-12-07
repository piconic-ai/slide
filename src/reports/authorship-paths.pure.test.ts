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
      '/my/slides?registration=daily_starts_exceeded',
    ],
    [
      {
        kind: 'refused',
        registration: { kind: 'new_author_limit', availableAt: 1764212640 },
      },
      '/my/slides?registration=new_author_limit&available=1764212640',
    ],
    [
      {
        kind: 'refused',
        registration: { kind: 'new_author_limit', availableAt: null },
      },
      '/my/slides?registration=new_author_limit',
    ],
    [
      { kind: 'refused', registration: { kind: 'claimed', id: 'a b&c' } },
      '/my/slides?registration=claimed&claim=a+b%26c',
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
    ['missing', 'missing'],
    ['wait', 'wait'],
    [undefined, null],
    ['', null],
    ['switched', null],
    ['<script>', null],
  ])(
    'Given %j in the address, When it is read, Then it is %j',
    (value, expected) => {
      expect(parseCheckResult(value)).toBe(expected)
    },
  )
})
