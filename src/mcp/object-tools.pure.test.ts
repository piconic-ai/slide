import { expect, test } from 'vitest'
import {
  acceptedScopes,
  getInput,
  removeInput,
  saveInput,
} from './object-tools'

const page = {
  object: 'external_talk_listing',
  gatheringUrl: 'https://slide.example/link/example.org/talk',
}
const listing = { ...page, listingId: 42 }
const save = (payload: unknown) => saveInput.safeParse({ payload }).success
const remove = (payload: unknown) => removeInput.safeParse({ payload }).success
const scopes = (tool: 'get' | 'save' | 'remove', payload: unknown) =>
  acceptedScopes(tool, { payload })

const files = [{ path: 'index.html', text: 'hello' }]

test('Given a missing slide name, When saving files, Then creation needs an explicit instruction', () => {
  expect(save({ object: 'slide', files })).toBe(false)
  expect(save({ object: 'slide', create: true, files })).toBe(true)
  expect(save({ object: 'slide', slide: 'talk', files })).toBe(true)
  expect(save({ object: 'slide', create: true, slide: 'talk', files })).toBe(
    false,
  )
})

test('Given a listed slide, When correcting its source or announcement, Then only a source change accepts and requires its previous URL', () => {
  expect(save({ ...listing, changes: { announcementUrl: null } })).toBe(true)
  expect(save({ ...listing, changes: { slideUrl: 'new' } })).toBe(false)
  expect(
    save({
      ...listing,
      expectedSlideUrl: 'old',
      changes: { title: 'Title', slideUrl: 'new', announcementUrl: null },
    }),
  ).toBe(true)
  expect(
    save({
      ...listing,
      expectedSlideUrl: 'old',
      changes: { title: 'Title' },
    }),
  ).toBe(false)
  expect(
    save({
      ...listing,
      changes: { playerUrl: 'https://example.org/player' },
    }),
  ).toBe(false)
})

test.each([
  { ...listing, changes: {} },
  { ...listing, changes: { url: 'https://example.org' } },
  { ...listing, changes: { announcementUrl: null, deleted: true } },
  { ...listing, changes: { announcementUrl: null }, remove: true },
  {
    ...page,
    slideUrl: 'https://example.org',
    title: 'title',
    changes: { announcementUrl: null },
  },
])(
  'Given an ambiguous or unsupported edit, When saving a listing, Then the edit is rejected',
  (args) => {
    expect(save(args)).toBe(false)
  },
)

test('Given an omission or an unknown field, When removing a listing, Then a single complete target is required', () => {
  expect(remove(listing)).toBe(true)
  expect(remove(page)).toBe(false)
  expect(remove({ ...listing, changes: {} })).toBe(false)
  expect(remove({ object: 'slide', slide: 'talk' })).toBe(false)
})

test('Given a get or save request, When its target changes, Then only the relevant permission is requested', () => {
  expect(scopes('get', { object: 'slide' })).toEqual([
    'slides:export',
    'slides:upload',
  ])
  expect(scopes('get', { object: 'slide', slide: 'talk' })).toEqual([
    'slides:upload',
  ])
  expect(scopes('get', { object: 'article', slide: 'talk' })).toEqual([
    'slides:export',
    'slides:upload',
  ])
  expect(scopes('get', { object: 'slide_files', slide: 'talk' })).toEqual([
    'slides:export',
  ])
  expect(scopes('save', { object: 'article', slide: 'talk' })).toEqual([
    'slides:upload',
  ])
  for (const tool of ['get', 'save', 'remove'] as const)
    expect(scopes(tool, page)).toEqual(['communities:external-talks'])
  expect(scopes('get', { object: 'constructor' })).toBeUndefined()
  expect(scopes('get', null)).toBeUndefined()
  expect(
    getInput.safeParse({ payload: { object: 'account', slide: 'talk' } })
      .success,
  ).toBe(false)
})

test('Given tool discovery, When a client requires an object root, Then variant choices are nested in the mandatory payload', () => {
  for (const schema of [getInput, saveInput, removeInput]) {
    expect(schema.toJSONSchema({ io: 'input' })).toMatchObject({
      type: 'object',
      additionalProperties: false,
      required: ['payload'],
      properties: { payload: { anyOf: expect.any(Array) } },
    })
    expect(schema.safeParse({ object: 'slide' }).success).toBe(false)
    expect(schema.safeParse({ payload: listing, remove: true }).success).toBe(
      false,
    )
  }
})

test('F48-AC80: Given sticky notes, When an agent chooses a tool, Then only get accepts them with export permission', () => {
  const payload = { object: 'sticky_notes' }
  expect(scopes('get', payload)).toEqual(['slides:export'])
  expect(getInput.safeParse({ payload }).success).toBe(true)
  expect(
    getInput.safeParse({
      payload: { ...payload, marked: true, words: '🌱'.repeat(100) },
    }).success,
  ).toBe(true)
  expect(save(payload)).toBe(false)
  expect(remove(payload)).toBe(false)
  for (const extra of [
    { color: 'red' },
    { marked: 'yes' },
    { words: '🌱'.repeat(101) },
    { cursor: 'a'.repeat(1501) },
    { userId: 'someone' },
  ])
    expect(
      getInput.safeParse({ payload: { ...payload, ...extra } }).success,
    ).toBe(false)
})
