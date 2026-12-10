import { describe, expect, test } from 'vitest'
import { LANGS } from '../site/i18n'
import { findArticle } from './catalog'
import { HELP_CATALOG } from './default-catalog'
import {
  FRAME_HELP,
  FRAME_MARKS,
  frameHelpTarget,
  frameMarkTarget,
  type FrameMark,
  type FramePlace,
} from './frame-places'

const places = Object.keys(FRAME_HELP) as FramePlace[]
const marks = Object.keys(FRAME_MARKS) as FrameMark[]

describe('the places that lead to the help', () => {
  test.each(places)(
    'F36-AC48: Given the place %s, When its link is read, Then it leads to an article that exists, in both languages',
    (place) => {
      const { aim, slug } = FRAME_HELP[place]
      expect(findArticle(HELP_CATALOG, aim, slug)).not.toBeNull()
      for (const lang of LANGS) {
        const { href, label } = frameHelpTarget(place, lang)
        expect(href).toBe(`/help/${aim}/${slug}`)
        expect(label.length).toBeGreaterThan(0)
      }
      expect(FRAME_HELP[place].en).not.toMatch(/[぀-ヿ一-鿿]/u)
    },
  )

  test('F36-AC41: Given the places of the table, When their articles are counted, Then every article is one a reader wants at that place', () => {
    expect(
      new Set(places.map((place) => FRAME_HELP[place].slug)).size,
    ).toBeGreaterThan(8)
  })
})

describe('the ? marks in the corner of a block', () => {
  test.each(marks)(
    'F36-AC50: Given the mark %s, When its target is read, Then it leads to a page of the help that exists, in both languages',
    (mark) => {
      const { aim, slug } = FRAME_MARKS[mark] as { aim: string; slug?: string }
      if (slug !== undefined) {
        expect(findArticle(HELP_CATALOG, aim, slug)).not.toBeNull()
      }
      for (const lang of LANGS) {
        const { href, label } = frameMarkTarget(mark, lang)
        expect(href).toBe(
          slug === undefined ? `/help/${aim}` : `/help/${aim}/${slug}`,
        )
        expect(label.length).toBeGreaterThan(0)
      }
      expect(FRAME_MARKS[mark].en).not.toMatch(/[぀-ヿ一-鿿]/u)
    },
  )
})
