import { expect, test } from 'vitest'
import { TimeTag } from './TimeTag'

test('Given the epoch, When rendered, Then it preserves the markup', () => {
  expect(String(<TimeTag seconds={0} />)).toBe(
    '<time datetime="1970-01-01T00:00:00.000Z">1970-01-01T00:00:00.000Z</time>',
  )
})

test('Given a negative timestamp, When rendered, Then it preserves the markup', () => {
  expect(String(<TimeTag seconds={-1} />)).toBe(
    '<time datetime="1969-12-31T23:59:59.000Z">1969-12-31T23:59:59.000Z</time>',
  )
})

test('Given no timestamp, When rendered, Then it preserves the markup', () => {
  expect(String(<TimeTag seconds={null} />)).toBe('まだありません')
})

test('Given a custom fallback, When rendered, Then it preserves the markup', () => {
  expect(String(<TimeTag seconds={null} none={'-'} />)).toBe('-')
})

test('Given an empty fallback, When rendered, Then it preserves the markup', () => {
  expect(String(<TimeTag seconds={null} none={''} />)).toBe('')
})
