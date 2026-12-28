import { expect, test } from 'vitest'
import { NOTE_KEY_SOURCE } from '../pages/note-key'
import { asksForNote } from './note-key'

// The text that the script of the slides holds, run with plain values.
const inSlides = new Function(
  `${NOTE_KEY_SOURCE}; return { asksForNote, isTheirs }`,
)() as {
  asksForNote: typeof asksForNote
  isTheirs: (element: {
    isContentEditable: boolean
    closest: (selector: string) => object | null
  }) => boolean
}

const key = (given: Partial<KeyboardEvent>) => ({
  key: 'm',
  code: 'KeyM',
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  repeat: false,
  isComposing: false,
  ...given,
})

test.each([
  ['M', {}, true],
  ['M with the shift key or in capitals', { key: 'M' }, true],
  ['the key of M in kana', { key: 'も' }, true],
  ['the key of M that an input method took', { key: 'Process' }, true],
  ['the M of a keyboard that has it elsewhere', { code: 'Semicolon' }, true],
  ['what that keyboard has in the place of M', { key: ',' }, false],
  ['another letter', { key: 'n', code: 'KeyN' }, false],
  ['a key without a letter', { key: 'ArrowRight', code: 'ArrowRight' }, false],
  ['M that is held down', { repeat: true }, false],
  ['M in a word that is being converted', { isComposing: true }, false],
  ['M with the control key', { ctrlKey: true }, false],
  ['M with the command key', { metaKey: true }, false],
  ['M with the option key', { altKey: true, key: 'µ' }, false],
])(
  'F48-AC152: Given %s, When it is pressed on the page or in the slides, Then both agree on whether it asks for a note',
  (_, given, isAsked) => {
    expect(asksForNote(key(given))).toBe(isAsked)
    expect(inSlides.asksForNote(key(given))).toBe(isAsked)
  },
)

test.each([
  ['input', true],
  ['textarea', true],
  ['select', true],
  ['dialog', true],
  ['[popover]', true],
  ['[role="dialog"]', true],
  ['[role="menu"]', true],
  ['section', false],
])(
  'F48-AC152: Given a key that is pressed in the slides within %s, When it is told whose it is, Then that of a field or of something open is theirs: %s',
  (around, isTheirs) => {
    const closest = (selector: string) =>
      selector.split(', ').includes(around) ? {} : null
    const { isTheirs: tell } = inSlides
    expect(tell({ isContentEditable: false, closest })).toBe(isTheirs)
    expect(tell({ isContentEditable: true, closest })).toBe(true)
  },
)
