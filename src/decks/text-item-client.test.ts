import { afterEach, expect, test, vi } from 'vitest'
import { LEAVE_EVENT } from '../drops/leave-event'
import { GIVE_UP_EVENT } from './give-up-event'
import { bindTextItem } from './text-item-client'

/** A part of the page, with what is inside it by the selectors that ask for it. */
class FakeElement extends EventTarget {
  hidden = true
  constructor(readonly inside: Record<string, unknown> = {}) {
    super()
  }
  querySelector = (selector: string) => this.inside[selector] ?? null
  closest = (selector: string) => this.inside[selector] ?? null
  contains = (other: unknown) => Object.values(this.inside).includes(other)
  focus = vi.fn()
}

class FakeField extends FakeElement {
  defaultValue = 'Saved'
  value = 'Saved'
  dataset: { saved?: string } = {}
  type = 'text'
  checked = true
  defaultChecked = true
  removeAttribute = vi.fn()
  form = new FakeElement()
  focused = false
  override focus = vi.fn(() => void (this.focused = true))
  setSelectionRange = vi.fn()
  matches = () => this.focused
}

afterEach(() => vi.unstubAllGlobals())

function setup(ids = ['deck-title'], about: Partial<FakeField> = {}) {
  const second = Object.assign(new FakeField(), about)
  vi.stubGlobal('Element', FakeElement)
  const field = new FakeField()
  const summary = new FakeElement()
  const giveUp = new FakeElement()
  const note = new FakeElement()
  const wrong = Object.assign(new FakeElement(), { remove: vi.fn() })
  const button = (dataset: object) =>
    Object.assign(new FakeElement(), { dataset })
  const refused = { remove: vi.fn() }
  const page = new FakeElement({ '#refused': refused })
  const item = Object.assign(
    new FakeElement({
      '#deck-title': field,
      '#second': second,
      summary,
      '[data-give-up]': giveUp,
      '[data-not-saved]': note,
      '#second-error': wrong,
    }),
    { open: false, ownerDocument: page },
  )
  const told: boolean[] = []
  const unbind = bindTextItem(
    item as unknown as HTMLDetailsElement,
    ids,
    (isSaved) => told.push(isSaved),
  )
  /** Sends an event that a part of the page may stop, and says whether it did. */
  const stops = (type: string, about: object = {}) => {
    const event = new Event(type, { cancelable: true })
    for (const [name, value] of Object.entries(about))
      Object.defineProperty(event, name, { value })
    page.dispatchEvent(event)
    return event.defaultPrevented
  }
  const type = (value: string) => {
    field.value = value
    field.dispatchEvent(new Event('input'))
  }
  const press = (part: FakeElement) =>
    part.dispatchEvent(new Event('click', { cancelable: true }))
  const link = (more: object = {}) =>
    new FakeElement({ 'a[href]': { target: '', dataset: {}, ...more } })
  return {
    item,
    second,
    wrong,
    refused,
    field,
    summary,
    giveUp,
    note,
    button,
    told,
    unbind,
    stops,
    type,
    press,
    link,
  }
}

test('F03-AC258: Given a line, When it is pressed, Then it is ready to be written in at its end, and closes at the next press', () => {
  const v = setup()
  expect(v.giveUp.hidden).toBe(false)
  v.press(v.summary)
  expect(v.item.open).toBe(true)
  expect(v.field.focus).toHaveBeenCalledTimes(1)
  expect(v.field.setSelectionRange).toHaveBeenCalledWith(5, 5)
  v.press(v.summary)
  expect(v.item.open).toBe(false)
  expect(v.field.focus).toHaveBeenCalledTimes(1)
})

test('F03-AC258: Given what is typed, When it is given up, Then the field has what is saved again and the line closes', () => {
  const v = setup()
  const heard: string[] = []
  v.item.addEventListener(GIVE_UP_EVENT, () => heard.push(v.field.value))
  v.press(v.summary)
  v.type('Other')
  expect(heard).toEqual([])
  v.press(v.giveUp)
  // What is in the line hears of it once all is as it was.
  expect(heard).toEqual(['Saved'])
  expect(v.told).toEqual([true, false, true])
  expect(v.field.value).toBe('Saved')
  expect(v.item.open).toBe(false)
  expect(v.summary.focus).toHaveBeenCalledTimes(1)
})

test.each([
  ['with something else left to mend', { '.field-error:not([hidden])': {} }, 0],
  ['with nothing else to mend', {}, 1],
])(
  'F28-AC129, F30-AC105: Given a refused form %s, When a line is given up, Then what was said over the lines goes only once nothing is left',
  (_what, errors, times) => {
    const v = setup()
    v.field.form = new FakeElement(errors)
    v.press(v.summary)
    v.press(v.giveUp)
    expect(v.refused.remove).toHaveBeenCalledTimes(times)
  },
)

test('F03-AC258: Given nothing typed, When another form is sent, a link is pressed or a file is taken, Then it goes on', () => {
  const v = setup()
  expect(v.stops('submit', { target: new FakeElement() })).toBe(false)
  expect(v.stops('click', { target: v.link() })).toBe(false)
  expect(v.stops(LEAVE_EVENT)).toBe(false)
  expect(v.note.hidden).toBe(true)
})

test('F03-AC258: Given words that are not saved, When something would lose them, Then it is stopped, and the line opens and says why until they are given up', () => {
  const v = setup()
  v.type('Other')
  expect(v.stops('submit', { target: new FakeElement() })).toBe(true)
  expect(v.item.open).toBe(true)
  expect(v.note.hidden).toBe(false)
  // The cursor is left where it is in a field that is being written in.
  expect(v.stops('click', { target: v.link() })).toBe(true)
  expect(v.stops(LEAVE_EVENT)).toBe(true)
  expect(v.field.focus).toHaveBeenCalledTimes(1)
  // So would any other button of its own line.
  expect(v.stops('submit', { submitter: v.button({}) })).toBe(true)
  v.press(v.giveUp)
  expect(v.note.hidden).toBe(true)
  expect(v.stops('submit', { target: new FakeElement() })).toBe(false)
})

test('F03-AC258: Given words that are not saved, When they are saved, replaced by the button of their own line, or left alone, Then nothing is stopped', () => {
  const v = setup()
  v.type('Other')
  expect(v.stops('submit', { target: v.field.form })).toBe(false)
  const revert = v.button({ replaces: 'deck-title' })
  expect(v.stops('submit', { submitter: revert })).toBe(false)
  for (const link of [{ target: '_blank' }, { dataset: { bfRouter: 'false' } }])
    expect(v.stops('click', { target: v.link(link) })).toBe(false)
  expect(v.stops('click', { target: v.link(), metaKey: true })).toBe(false)
  expect(v.stops('click', { target: new FakeElement() })).toBe(false)
  expect(v.note.hidden).toBe(true)
})

test.each([
  ['given up', (v: ReturnType<typeof setup>) => v.press(v.giveUp)],
  [
    'put back by hand and left',
    (v: ReturnType<typeof setup>) => {
      v.type('Saved')
      v.field.dispatchEvent(new Event('blur'))
    },
  ],
  [
    'put back by hand and closed',
    (v: ReturnType<typeof setup>) => {
      v.type('Saved')
      v.press(v.summary)
    },
  ],
])(
  'F03-AC258: Given a version that arrived while words were typed, When they are %s, Then the page is read anew, once',
  (_how, settle) => {
    const v = setup()
    const readAnew = vi.fn()
    v.type('Other')
    expect(v.stops(LEAVE_EVENT, { detail: readAnew })).toBe(true)
    // What is stopped later does not take its place, and is not done later.
    expect(v.stops(LEAVE_EVENT)).toBe(true)
    v.field.dispatchEvent(new Event('blur'))
    expect(readAnew).not.toHaveBeenCalled()
    settle(v)
    expect(readAnew).toHaveBeenCalledTimes(1)
    v.press(v.giveUp)
    expect(readAnew).toHaveBeenCalledTimes(1)
  },
)

test('Given a line that is gone, or without its parts, When something is sent, Then nobody stops it', () => {
  const v = setup()
  v.type('Other')
  v.unbind()
  expect(v.stops('submit', { target: new FakeElement() })).toBe(false)
  expect(() =>
    bindTextItem(
      new FakeElement() as unknown as HTMLDetailsElement,
      ['deck-title'],
      () => {},
    )(),
  ).not.toThrow()
})

test('F28-AC129: Given several fields, When one changes, Then the line reports unsaved changes until all match', () => {
  const v = setup(['deck-title', 'second'])
  v.second.value = 'Changed'
  v.second.dispatchEvent(new Event('input'))
  expect(v.told.at(-1)).toBe(false)
  v.type('Saved')
  expect(v.told.at(-1)).toBe(false)
  v.second.value = v.second.defaultValue
  v.second.dispatchEvent(new Event('input'))
  expect(v.told.at(-1)).toBe(true)
})

test('F28-AC129: Given several edited fields, When the author cancels, Then every field is restored and the line closes', () => {
  const v = setup(['deck-title', 'second'])
  v.press(v.summary)
  v.type('First')
  v.second.value = 'Second'
  v.second.dispatchEvent(new Event('input'))
  v.press(v.giveUp)
  expect(v.field.value).toBe(v.field.defaultValue)
  expect(v.second.value).toBe(v.second.defaultValue)
  expect(v.told.at(-1)).toBe(true)
  expect(v.item.open).toBe(false)
})

test('F28-AC129: Given a refused form that comes back with what was typed, When its line is bound and then given up, Then it says at once that this is not saved, and goes back to what is, without what was wrong', () => {
  const v = setup(['deck-title', 'second'], {
    value: 'Typed',
    defaultValue: 'Typed',
    dataset: { saved: 'Kept' },
  })
  expect(v.told).toEqual([false])
  v.press(v.giveUp)
  expect(v.second.value).toBe('Kept')
  expect(v.second.removeAttribute).toHaveBeenCalledWith('aria-invalid')
  expect(v.wrong.remove).toHaveBeenCalled()
  expect(v.told.at(-1)).toBe(true)
})

test.each([
  ['as it was sent', {}, true],
  ['as it was chosen in a refused form', { saved: 'off' }, false],
] as const)(
  'F28-AC129: Given a line with a box to tick, %s, When it is changed and given up, Then it is told apart from what is saved, and goes back to that',
  (_, dataset, isSaved) => {
    const v = setup(['second'], { type: 'checkbox', dataset })
    expect(v.told).toEqual([isSaved])
    v.press(v.summary)
    expect(v.item.open).toBe(true)
    // Nothing is there to be written, so no keyboard comes.
    expect(v.second.focus).not.toHaveBeenCalled()
    v.second.checked = false
    v.second.dispatchEvent(new Event('input'))
    expect(v.told.at(-1)).toBe(!isSaved)
    v.press(v.giveUp)
    expect(v.second.checked).toBe(isSaved)
    expect(v.told.at(-1)).toBe(true)
  },
)
