import { describe, expect, it } from 'vitest'
import { pageTextOf } from './page-text'

describe('pageTextOf', () => {
  it('F47-AC39: Given Open Graph tags, When the page is read, Then they give the title and description', () => {
    expect(
      pageTextOf(`<html><head>
        <title>Site | Talk</title>
        <meta name="description" content="Plain">
        <meta property="og:title" content=" Talk &amp; Demo ">
        <meta property="og:description" content="About
          the talk">
      </head><body></body></html>`),
    ).toEqual({ title: 'Talk & Demo', description: 'About the talk' })
  })

  it('F47-AC39: Given no Open Graph tags, When the page is read, Then <title> and the meta description stand in', () => {
    expect(
      pageTextOf(
        '<head><title>Talk</title><meta name="description" content="About"></head>',
      ),
    ).toEqual({ title: 'Talk', description: 'About' })
  })

  it('Given the first of several tags, a blank one, and tags in the body, When the page is read, Then only the first useful one in the head counts', () => {
    expect(
      pageTextOf(`<head>
        <meta property="og:title" content="  ">
        <meta name="og:title" content="First">
        <meta property="og:title" content="Second">
      </head><body><meta property="og:description" content="Late"></body>`),
    ).toEqual({ title: 'First', description: null })
  })

  it('F47-AC41: Given a page that says nothing, When it is read, Then there is no title or description', () => {
    expect(pageTextOf('')).toEqual({ title: null, description: null })
    expect(pageTextOf('<p>Only text</p>')).toEqual({
      title: null,
      description: null,
    })
  })

  it('Given a very long title and description, When the page is read, Then they are cut to what the form allows', () => {
    const text = pageTextOf(
      `<head><meta property="og:title" content="${'𠮷'.repeat(250)}"><meta property="og:description" content="${'あ'.repeat(400)}"></head>`,
    )
    expect([...(text.title ?? '')].length).toBe(200)
    expect([...(text.description ?? '')].length).toBe(300)
  })
})
