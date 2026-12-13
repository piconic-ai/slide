import { expect, test } from 'vitest'
import { loadReadingFrame } from './reading-frame-client'

/** A frame that counts the navigations its address starts. */
function frame(initial: string | null) {
  let address = initial
  const navigations: string[] = []
  return {
    navigations,
    element: {
      getAttribute: (name: string) => (name === 'src' ? address : null),
      setAttribute: (name: string, value: string) => {
        if (name !== 'src') return
        address = value
        navigations.push(value)
      },
    } as unknown as Element,
  }
}

test('F49-AC59: Given a reading frame without an address, When it is loaded, Then it navigates to its page once', () => {
  const { element, navigations } = frame(null)
  loadReadingFrame(element, 'https://deck.example/#5')
  expect(navigations).toEqual(['https://deck.example/#5'])
})

test('F49-AC59: Given a reading frame already at its page, When it is loaded again, Then it does not navigate a second time', () => {
  const { element, navigations } = frame('https://deck.example/#5')
  loadReadingFrame(element, 'https://deck.example/#5')
  loadReadingFrame(element, 'https://deck.example/#5')
  expect(navigations).toEqual([])
})

test('F49-AC59: Given a reading frame at another page, When it is loaded, Then it navigates to the new page', () => {
  const { element, navigations } = frame('https://deck.example/#4')
  loadReadingFrame(element, 'https://deck.example/#5')
  expect(navigations).toEqual(['https://deck.example/#5'])
})
