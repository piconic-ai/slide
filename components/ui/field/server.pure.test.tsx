/** @jsxImportSource hono/jsx */
import { expect, test } from 'vitest'
import { fieldState } from '../../../src/site/field'
import { PageField } from './server'

const drawn = (words: { note?: string; error?: string | null }) =>
  String(
    <PageField id="name" label="Name" {...words}>
      <input {...fieldState('name', words)} />
    </PageField>,
  )

const LABEL = '<div class="field"><label for="name">Name</label>'
const ERROR = '<p class="field-error" id="name-error" role="alert">Too long</p>'
const NOTE = '<p class="field-note" id="name-note">Up to 50</p>'

test.each([
  [{}, '<input id="name"/>'],
  [
    { note: 'Up to 50' },
    '<input id="name" aria-describedby="name-note"/>' + NOTE,
  ],
  [
    { error: 'Too long' },
    '<input id="name" aria-invalid="true" aria-describedby="name-error"/>' +
      ERROR,
  ],
  [
    { note: 'Up to 50', error: 'Too long' },
    '<input id="name" aria-invalid="true" aria-describedby="name-error name-note"/>' +
      ERROR +
      NOTE,
  ],
  [{ note: '', error: null }, '<input id="name"/>'],
])(
  'Given a field with %j, When drawn, Then its name comes first, what is wrong and the note follow it, and it names those that are there',
  (words, inside) => {
    expect(drawn(words)).toBe(LABEL + inside + '</div>')
  },
)
