import { expect, test, vi } from 'vitest'
import { createBackdropPress, handOffToEndCard } from './end-card-press'

test.each([
  ['outside', 'outside', true],
  ['inside', 'outside', false],
  ['outside', 'inside', false],
  ['inside', 'inside', false],
] as const)(
  'F48-AC38: Given a press that starts %s and ends %s the card, When released, Then closed is %s',
  (start, end, closed) => {
    const close = vi.fn()
    const press = createBackdropPress(
      (where: 'inside' | 'outside') => where === 'outside',
      close,
    )
    press.down(start)
    press.up(end)
    // The click of a drag goes to what holds both, which is beside the card.
    press.click('outside')
    expect(close).toHaveBeenCalledTimes(closed ? 1 : 0)
    press.click('outside')
    expect(close).toHaveBeenCalledTimes(closed ? 1 : 0)
  },
)

test.each([
  [true, 'memo', true],
  [true, 'card', true],
  [false, 'memo', false],
] as const)(
  'F48-AC139: Given the card of the last page open %s with its %s to write on, When the button of the note is pressed, Then the card takes the focus: %s',
  (isOpen, there, taken) => {
    const focus = vi.fn()
    const viewer = {
      hasAttribute: (name: string) => isOpen && name === 'data-end-card-open',
      querySelector: (selector: string) =>
        selector ===
        { memo: '.end-card textarea:not([disabled])', card: '.end-card' }[there]
          ? { focus }
          : null,
    }
    expect(handOffToEndCard(viewer)).toBe(taken)
    expect(focus).toHaveBeenCalledTimes(taken ? 1 : 0)
  },
)

test('Given slides without such a card, When the button of the note is pressed, Then nothing takes it over', () => {
  expect(handOffToEndCard(undefined)).toBe(false)
})
