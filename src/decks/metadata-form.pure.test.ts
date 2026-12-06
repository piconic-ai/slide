import { describe, expect, it } from 'vitest'
import {
  isRegisteredTitle,
  METADATA_NOTICES,
  parseMetadataForm,
  parseMetadataNotice,
} from './metadata-form'

const form = (fields: Record<string, unknown>) => ({
  title: 'Talk',
  title_before: 'Talk',
  description: 'About it',
  description_before: 'About it',
  ...fields,
})

describe('parseMetadataForm', () => {
  it('F47-AC36: Given only the title was edited, When the form is read, Then only the title is saved', () => {
    expect(parseMetadataForm(form({ title: ' New talk ' }))).toEqual({
      kind: 'changes',
      changes: { title: 'New talk' },
    })
  })

  it('F47-AC36: Given only the description was edited, When the form is read, Then only the description is saved', () => {
    expect(parseMetadataForm(form({ description: 'Other' }))).toEqual({
      kind: 'changes',
      changes: { description: 'Other' },
    })
  })

  it('Given both fields were edited, When the form is read, Then both are saved', () => {
    expect(parseMetadataForm(form({ title: 'A', description: 'B' }))).toEqual({
      kind: 'changes',
      changes: { title: 'A', description: 'B' },
    })
  })

  it('Given the description was emptied, When the form is read, Then the empty description is saved', () => {
    expect(parseMetadataForm(form({ description: '   ' }))).toEqual({
      kind: 'changes',
      changes: { description: '' },
    })
  })

  it('Given nothing was edited, or only spaces were added around a value, When the form is read, Then nothing is saved', () => {
    expect(parseMetadataForm(form({}))).toEqual({ kind: 'unchanged' })
    expect(parseMetadataForm(form({ title: '  Talk ' }))).toEqual({
      kind: 'unchanged',
    })
  })

  it('Given a page without the shown values, When the form is read, Then the fields count as edited', () => {
    expect(
      parseMetadataForm({ title: 'Talk', description: 'About it' }),
    ).toEqual({
      kind: 'changes',
      changes: { title: 'Talk', description: 'About it' },
    })
  })

  it.each([
    ['an empty title', { title: '  ' }],
    ['a title over 200 characters', { title: 'あ'.repeat(201) }],
    ['a description over 300 characters', { description: '𠮷'.repeat(301) }],
    ['a missing title', { title: undefined }],
    ['a missing description', { description: undefined }],
    ['a file instead of text', { title: new Blob(['x']) }],
  ])('Given %s, When the form is read, Then it is refused', (_, fields) => {
    expect(parseMetadataForm(form(fields))).toEqual({ kind: 'invalid' })
  })

  it('Given a title of exactly 200 characters and a description of 300, When the form is read, Then they are saved', () => {
    expect(
      parseMetadataForm(
        form({ title: '𠮷'.repeat(200), description: 'あ'.repeat(300) }),
      ).kind,
    ).toBe('changes')
  })
})

describe('parseMetadataNotice', () => {
  it.each(METADATA_NOTICES)('Given %s, Then it is read', (notice) => {
    expect(parseMetadataNotice(notice)).toBe(notice)
  })

  it.each([undefined, '', 'SAVED', 'renamed', ['saved']])(
    'Given %j, Then there is no notice',
    (value) => {
      expect(parseMetadataNotice(value)).toBeNull()
    },
  )
})

describe('isRegisteredTitle', () => {
  it('Given the title registration gave, Then it is the registered title', () => {
    expect(
      isRegisteredTitle(
        'speakerdeck.com/example/talk',
        'https://speakerdeck.com/example/talk',
      ),
    ).toBe(true)
  })

  it.each([
    ['a title the author wrote', 'My talk', 'https://speakerdeck.com/a/b'],
    ['a hosted slide', 'speakerdeck.com/a/b', null],
    ['a damaged source', 'speakerdeck.com/a/b', 'not a url'],
  ])('Given %s, Then it is not', (_, title, source) => {
    expect(isRegisteredTitle(title, source)).toBe(false)
  })
})
