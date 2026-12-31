import { expect, test } from 'vitest'
import { inLanguage } from './shown-slide'

const kept = {
  language: 'en',
  titles: new Map([
    ['title', 'First'],
    ['both', 'Second'],
  ]),
  covers: new Set(['cover', 'both', '1']),
} as const

test.each([
  ['title', 'First', undefined],
  ['cover', undefined, 'en'],
  ['both', 'Second', 'en'],
] as const)(
  'F50-AC300: Given %s kept, When a slide is listed, Then only available translations appear',
  (id, translated, language) => {
    const cover = { kind: 'deployment', id } as const
    const slide = { cover, title: '題名' }
    expect(inLanguage(slide, kept)).toStrictEqual({
      title: slide.title,
      cover: language ? { ...cover, language } : cover,
      ...(translated ? { translated } : {}),
    })
  },
)

test('F50-AC300: Given an external talk or undefined translations, When listed, Then the slide is unchanged', () => {
  const talk = { cover: { kind: 'external-talk', id: 1 } } as const
  const slide = { cover: { kind: 'deployment', id: 'both' } } as const
  expect(inLanguage(talk, kept)).toBe(talk)
  expect(inLanguage(slide, undefined)).toBe(slide)
})
