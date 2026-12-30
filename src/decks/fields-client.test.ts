import { expect, test, vi } from 'vitest'
import { followFields } from './fields-client'

function setup(values: Record<string, string>) {
  const editor = Object.assign(new EventTarget(), {
    querySelector: (selector: string) =>
      selector in values ? { value: values[selector] } : null,
  })
  const show = vi.fn()
  const stop = followFields(editor as unknown as HTMLElement, show)
  return { editor, show, stop, values }
}

test('F03-AC291: Given the fields of a slide’s page, When one changes, Then what they hold is told, from the start and until it is ended', () => {
  const { editor, show, stop, values } = setup({
    '#deck-title': 'Talk',
    '#deck-description': '',
    'input[name="colours"]:checked': 'matcha',
  })
  expect(show).toHaveBeenLastCalledWith({
    title: 'Talk',
    description: '',
    colours: 'matcha',
  })
  values['#deck-title'] = 'Talk again'
  editor.dispatchEvent(new Event('input'))
  expect(show).toHaveBeenLastCalledWith(
    expect.objectContaining({ title: 'Talk again' }),
  )
  editor.dispatchEvent(new Event('change'))
  expect(show).toHaveBeenCalledTimes(3)
  stop()
  editor.dispatchEvent(new Event('input'))
  expect(show).toHaveBeenCalledTimes(3)
})

test('F03-AC291: Given a page without the fields, or colours of another version, When it is read, Then nothing is told for them', () => {
  expect(setup({}).show).toHaveBeenLastCalledWith({
    title: null,
    description: null,
    colours: null,
  })
  expect(
    setup({ 'input[name="colours"]:checked': 'gone' }).show,
  ).toHaveBeenLastCalledWith(expect.objectContaining({ colours: null }))
})
