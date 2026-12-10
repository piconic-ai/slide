import { expect, test } from 'vitest'
import { OPERATOR_PAGES } from './operator-nav'

test('Given the pages, When listed, Then metrics and operations are among them', () => {
  expect(OPERATOR_PAGES.map((page) => page.label)).toEqual([
    '運営',
    '計測',
    '運用',
  ])
})
