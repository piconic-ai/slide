import { afterEach, expect, test, vi } from 'vitest'
import { mountQuietFocus } from './quiet-focus-client'

/** What may have the focus, as far as the script looks at it. */
class Part {
  quiet = false
  constructor(private readonly tag: string) {}
  matches(selector: string) {
    return selector.split(', ').includes(this.tag)
  }
  setAttribute() {
    this.quiet = true
  }
  removeAttribute() {
    this.quiet = false
  }
}

function reader() {
  const view = new EventTarget()
  const page = Object.assign(new EventTarget(), {
    activeElement: null as Part | null,
  })
  vi.stubGlobal('window', view)
  vi.stubGlobal('document', page)
  vi.stubGlobal('Element', Part)
  mountQuietFocus()

  const hear = (type: string, more: { target?: Part } = {}) => {
    const event = new Event(type)
    for (const [name, value] of Object.entries(more))
      Object.defineProperty(event, name, { value })
    page.dispatchEvent(event)
  }
  return {
    press: () => hear('pointerdown'),
    key: (held = {}) => hear('keydown', held),
    /** As a browser tells of it, by whatever the focus came. */
    focus(target: Part) {
      const last = page.activeElement
      page.activeElement = null
      if (last) hear('focusout', { target: last })
      page.activeElement = target
      hear('focusin', { target })
    },
    /** Another window has the focus. What has that of the page stays the same. */
    leave() {
      hear('focusout', { target: page.activeElement! })
      view.dispatchEvent(new Event('blur'))
    },
    comeBack: () => hear('focusin', { target: page.activeElement! }),
  }
}

afterEach(() => vi.unstubAllGlobals())

test('F03-AC304: Given a press, When the focus is brought to a button and on to the next, Then the one that has it is quiet, and no other', () => {
  const { press, focus } = reader()
  const [first, next] = [new Part('button'), new Part('a')]
  press()
  focus(first)
  expect([first.quiet, next.quiet]).toEqual([true, false])
  focus(next)
  expect([first.quiet, next.quiet]).toEqual([false, true])
})

test('F03-AC304: Given a press, When the focus is brought to what one types in, Then it is not quiet', () => {
  const { press, focus } = reader()
  const field = new Part('textarea')
  press()
  focus(field)
  expect(field.quiet).toBe(false)
})

test('F03-AC304: Given a button that is quiet, When a key is pressed, Then it is so no more, nor is what the keys reach, but those of the browser leave it', () => {
  const { press, focus, key } = reader()
  const [button, next] = [new Part('button'), new Part('button')]
  press()
  focus(button)
  for (const held of ['metaKey', 'ctrlKey', 'altKey']) key({ [held]: true })
  expect(button.quiet).toBe(true)
  key()
  expect(button.quiet).toBe(false)
  focus(next)
  expect(next.quiet).toBe(false)
})

test.each([
  ['Option and Tab, which go on to links in Safari,', { altKey: true }],
  ['Control and End, which go to the end of a menu,', { ctrlKey: true }],
])(
  'F03-AC304: Given a button that is quiet, When %s are pressed, Then what they reach is not',
  (_, held) => {
    const { press, focus, key } = reader()
    const next = new Part('button')
    press()
    focus(new Part('button'))
    key(held)
    focus(next)
    expect(next.quiet).toBe(false)
  },
)

test('F03-AC304: Given a button that is quiet, When the reader comes back from another window or from the slides, Then it still is, but not what the keys reach from there', () => {
  const { press, focus, leave, comeBack } = reader()
  const [button, next] = [new Part('button'), new Part('button')]
  press()
  focus(button)
  leave()
  comeBack()
  expect(button.quiet).toBe(true)
  leave()
  focus(next)
  expect([button.quiet, next.quiet]).toEqual([false, false])
})
