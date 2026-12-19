import { expect, it } from 'vitest'
import { testDeclarations } from './browser-tests.mjs'

it('Given plain declarations, when counted, then each it and test is one', () => {
  const source = `
    describe('group', () => {
      it('a', () => {})
      test('b', async () => {})
    })
  `
  expect(testDeclarations(source)).toBe(2)
})

it('Given modifiers, when counted, then skipped, focused and concurrent tests still count', () => {
  const source = `
    it.skip('a', () => {})
    it.only('b', () => {})
    test.concurrent('c', () => {})
    it.concurrent.skip('d', () => {})
    test.fails('e', () => {})
  `
  expect(testDeclarations(source)).toBe(5)
})

it('Given table and conditional factories, when counted, then the declaring call counts once', () => {
  const source = `
    it.each([1, 2, 3])('row %i', () => {})
    test.for([['a'], ['b']])('row %s', () => {})
    it.skipIf(process.env.CI)('local only', () => {})
    test.runIf(true)('when enabled', () => {})
  `
  expect(testDeclarations(source)).toBe(4)
})

it('Given calls that are not test declarations, when counted, then they are ignored', () => {
  const source = `
    const it2 = it
    describe('only a group', () => {})
    beforeEach(() => {})
    expect(item.test('x')).toBe(true)
    page.it('x')
    /test/.test('x')
  `
  expect(testDeclarations(source)).toBe(0)
})

it('Given declarations made inside a loop or a helper, when counted, then each written call counts once', () => {
  const source = `
    for (const name of names) it(name, () => {})
    function suite() { test('inside', () => {}) }
  `
  expect(testDeclarations(source)).toBe(2)
})

it('Given a TSX test file, when counted, then JSX does not break the count', () => {
  const source = `
    it('renders', () => {
      render(<Card title="a" />)
    })
  `
  expect(testDeclarations(source, 'card.browser.test.tsx')).toBe(1)
})

it('Given tagged-template tables and chained factories, when counted, then the declaring call counts once', () => {
  const source = [
    'it.each`',
    '  a | b',
    '  ${1} | ${2}',
    "`('adds $a and $b', () => {})",
    "it.skipIf(process.env.CI).each([1])('row %i', () => {})",
  ].join('\n')
  expect(testDeclarations(source)).toBe(2)
})

it('Given runners kept under other names, when counted, then calls through the names count and the factory calls do not', () => {
  const source = `
    const chromiumOnly = test.skipIf(browserName !== 'chromium')
    const withPage = test.extend({ page: async ({}, use) => use(1) })
    const alsoChromium = chromiumOnly
    chromiumOnly('a', () => {})
    withPage('b', () => {})
    alsoChromium.skip('c', () => {})
    const notARunner = helper()
    notARunner('d')
  `
  expect(testDeclarations(source)).toBe(3)
})

it('Given runners imported from vitest under other names, when counted, then calls through those names count', () => {
  const source = `
    import { expect, test as browserTest, it as check } from 'vitest'
    import { helper as notVitest } from './helpers'
    browserTest('a', () => {})
    check.skip('b', () => {})
    notVitest('c', () => {})
  `
  expect(testDeclarations(source)).toBe(2)
})
