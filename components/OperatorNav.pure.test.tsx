import { expect, test } from 'vitest'
import { OperatorNav } from './OperatorNav'

test('Given /, When rendered, Then it preserves the markup', () => {
  expect(String(<OperatorNav current="/" />)).toBe(
    '<nav class="operator-nav" aria-label="運営の画面"><ul><li><a href="/" aria-current="page">運営</a></li><li><a href="/metrics">計測</a></li><li><a href="/operations">運用</a></li></ul></nav>',
  )
})

test('Given /metrics, When rendered, Then it preserves the markup', () => {
  expect(String(<OperatorNav current="/metrics" />)).toBe(
    '<nav class="operator-nav" aria-label="運営の画面"><ul><li><a href="/">運営</a></li><li><a href="/metrics" aria-current="page">計測</a></li><li><a href="/operations">運用</a></li></ul></nav>',
  )
})

test('Given /operations, When rendered, Then it preserves the markup', () => {
  expect(String(<OperatorNav current="/operations" />)).toBe(
    '<nav class="operator-nav" aria-label="運営の画面"><ul><li><a href="/">運営</a></li><li><a href="/metrics">計測</a></li><li><a href="/operations" aria-current="page">運用</a></li></ul></nav>',
  )
})
