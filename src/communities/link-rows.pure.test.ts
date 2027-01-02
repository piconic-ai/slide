import { expect, test } from 'vitest'
import { rowsShown, stillWrong, withoutRow } from './link-rows'

test('F30-AC104: Given three links, When removing the middle one, Then the last moves up and leaves a blank', () => {
  expect(withoutRow(['a', 'b', 'c'], 1)).toEqual(['a', 'c', ''])
})

test('F30-AC104: Given two links, When removing the last, Then the first stays in place', () => {
  expect(withoutRow(['a', 'b'], 1)).toEqual(['a', ''])
})

test('F30-AC104: Given one row, When removing its link, Then one blank row remains visible', () => {
  const values = withoutRow(['a'], 0)
  expect(values).toEqual([''])
  expect(rowsShown(values, 0)).toBe(1)
})

test('F30-AC104: Given a blank between links, When restoring values, Then all links and any extra shown rows stay visible', () => {
  const values = ['a', '', 'c', '']
  expect(rowsShown(values, 1)).toBe(3)
  expect(rowsShown(values, 4)).toBe(4)
  expect(withoutRow(values, 0)).toEqual(['', 'c', '', ''])
})

test('F30-AC105: Given links that were refused, When one is what is saved again, Then only the others are still wrong, and on a form with nothing saved all of them are', () => {
  const problems = ['taken', 'not a top page', null]
  const values = ['https://a.example/', 'https://b.example/x', '']
  expect(stillWrong(problems, values, ['https://a.example/', '', ''])).toEqual([
    null,
    'not a top page',
    null,
  ])
  expect(stillWrong(problems, values, [undefined, undefined])).toEqual(problems)
})
