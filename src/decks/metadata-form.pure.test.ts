import { describe, expect, it } from 'vitest'
import {
  isRegisteredTitle,
  metadataViewOf,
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
    expect(parseMetadataForm(form(fields))).toEqual({
      kind: 'invalid',
      field: 'description' in fields ? 'description' : 'title',
      changes: {},
    })
  })

  it.each([
    ['title', { title: ' ', description: 'New' }, { description: 'New' }],
    [
      'description',
      { title: 'New', description: 'あ'.repeat(301) },
      { title: 'New' },
    ],
    ['title', { title: '', description: 'あ'.repeat(301) }, {}],
  ])(
    'F03-AC258: Given a %s that cannot be saved, When the form is read, Then what is right in the other field is still saved',
    (field, fields, changes) => {
      expect(parseMetadataForm(form(fields))).toEqual({
        kind: 'invalid',
        field,
        changes,
      })
    },
  )

  it('Given an unchanged registered title over 200 characters, When only the description is edited, Then the description is saved', () => {
    const long = `speakerdeck.com/example/${'a'.repeat(210)}`
    expect(
      parseMetadataForm(
        form({ title: long, title_before: long, description: 'New' }),
      ),
    ).toEqual({ kind: 'changes', changes: { description: 'New' } })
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

describe('parseMetadataForm, reverting', () => {
  it.each(['title', 'description'] as const)(
    'F47-AC38: Given the revert button of %s, When the form is read, Then only that field goes back to the source',
    (field) => {
      expect(parseMetadataForm({ revert: field })).toEqual({
        kind: 'revert',
        field,
      })
    },
  )

  it.each(['', 'TITLE', 'slug', ['title']])(
    'Given a revert of %j, When the form is read, Then it is refused',
    (revert) => {
      expect(parseMetadataForm({ revert })).toEqual({
        kind: 'invalid',
        field: 'title',
        changes: {},
      })
    },
  )
})

describe('metadataViewOf', () => {
  const source = 'https://speakerdeck.com/a/b'
  const row = (fields: Partial<Parameters<typeof metadataViewOf>[0] & {}>) => ({
    manual_title: null,
    manual_description: null,
    original_title: null,
    original_description: null,
    source,
    ...fields,
  })

  it('Given an external slide never titled by its author, Then the page asks for a title', () => {
    expect(
      metadataViewOf(
        row({ original_title: 'speakerdeck.com/a/b' }),
        'speakerdeck.com/a/b',
        null,
      ),
    ).toMatchObject({ description: '', notice: null, registeredTitle: true })
  })

  it('Given the author saved the address itself as the title, Then the page does not ask again', () => {
    expect(
      metadataViewOf(
        row({ manual_title: 'speakerdeck.com/a/b', manual_description: 'x' }),
        'speakerdeck.com/a/b',
        'saved',
      ),
    ).toMatchObject({
      description: 'x',
      notice: 'saved',
      registeredTitle: false,
    })
  })

  it("F47-AC37: Given saved and unsaved fields, Then the page shows what the source says and which fields hold the author's value", () => {
    expect(
      metadataViewOf(
        row({
          manual_title: 'Mine',
          original_title: 'From HTML',
          original_description: 'About',
          source: null,
        }),
        'Mine',
        null,
      ),
    ).toEqual({
      description: 'About',
      notice: null,
      registeredTitle: false,
      original: { title: 'From HTML', description: 'About' },
      manual: { title: true, description: false },
    })
  })

  it("Given an emptied description, Then the field is empty and still the author's", () => {
    expect(
      metadataViewOf(
        row({ manual_description: '', original_description: 'About' }),
        'Talk',
        null,
      ),
    ).toMatchObject({
      description: '',
      manual: { title: false, description: true },
    })
  })

  it('Given no row, Then nothing is asked and the description is empty', () => {
    expect(metadataViewOf(null, 'talk', null)).toEqual({
      description: '',
      notice: null,
      registeredTitle: false,
      original: { title: null, description: null },
      manual: { title: false, description: false },
    })
  })
})
