/** @jsxImportSource hono/jsx */
import { expect, test } from 'vitest'
import { FaceImage } from '@/components/FaceImage'
import { withoutBfMarks } from '../site/test-bf-marks'

// FaceImage is a client component, so its root carries props JSON and a root mark; these tests check the image markup.
function imageMarkup(html: string): string {
  return withoutBfMarks(html).replace(/ bf-(?:p|r)="[^"]*"/gu, '')
}

test('F28-AC123: Given only a src, When rendered, Then the portrait preserves its markup', () => {
  expect(imageMarkup(String(<FaceImage src="/face" />))).toBe(
    '<img data-cover="" src="/face" alt="" loading="lazy" referrerpolicy="no-referrer"/>',
  )
})

test('F28-AC123: Given a portrait class, When rendered, Then the portrait preserves its markup', () => {
  expect(
    imageMarkup(String(<FaceImage src="/face" className="portrait-image" />)),
  ).toBe(
    '<img data-cover="" class="portrait-image" src="/face" alt="" loading="lazy" referrerpolicy="no-referrer"/>',
  )
})

test('F28-AC123: Given a width of 20, When rendered, Then the portrait preserves its markup', () => {
  expect(imageMarkup(String(<FaceImage src="/face" shown={20} />))).toBe(
    '<img data-cover="" src="/face" srcset="/face?s=96 96w, /face 256w" sizes="20px" alt="" loading="lazy" referrerpolicy="no-referrer"/>',
  )
})

test('F28-AC123: Given a class and width, When rendered, Then the portrait preserves its markup', () => {
  expect(
    imageMarkup(
      String(<FaceImage src="/face" className="portrait-image" shown={20} />),
    ),
  ).toBe(
    '<img data-cover="" class="portrait-image" src="/face" srcset="/face?s=96 96w, /face 256w" sizes="20px" alt="" loading="lazy" referrerpolicy="no-referrer"/>',
  )
})

test('F28-AC123: Given a zero width, When rendered, Then the portrait preserves its markup', () => {
  expect(imageMarkup(String(<FaceImage src="/face" shown={0} />))).toBe(
    '<img data-cover="" src="/face" srcset="/face?s=96 96w, /face 256w" sizes="0px" alt="" loading="lazy" referrerpolicy="no-referrer"/>',
  )
})

test('F28-AC123: Given an empty class, When rendered, Then the portrait preserves its markup', () => {
  expect(imageMarkup(String(<FaceImage src="/face" className="" />))).toBe(
    '<img data-cover="" src="/face" alt="" loading="lazy" referrerpolicy="no-referrer"/>',
  )
})

test('F28-AC123: Given a URL with reserved characters, When rendered, Then the portrait preserves its markup', () => {
  expect(imageMarkup(String(<FaceImage src={'/f?a=1&b="2"'} />))).toBe(
    '<img data-cover="" src="/f?a=1&amp;b=&quot;2&quot;" alt="" loading="lazy" referrerpolicy="no-referrer"/>',
  )
})

test('F28-AC123: Given an angle bracket, When rendered, Then the portrait preserves its markup', () => {
  expect(imageMarkup(String(<FaceImage src={'/f?x=<'} />))).toBe(
    '<img data-cover="" src="/f?x=&lt;" alt="" loading="lazy" referrerpolicy="no-referrer"/>',
  )
})

test('F28-AC123: Given an initial, When rendered, Then the portrait preserves its markup', () => {
  expect(imageMarkup(String(<span>A{<FaceImage src="/face" />}</span>))).toBe(
    '<span>A<img data-cover="" src="/face" alt="" loading="lazy" referrerpolicy="no-referrer"/></span>',
  )
})
