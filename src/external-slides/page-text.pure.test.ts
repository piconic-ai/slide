import { describe, expect, it } from 'vitest'
import { descriptionMetasOf, pageTextOf } from './page-text'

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

describe('descriptionMetasOf', () => {
  it('F47-AC53: Given the three description tags, When the page is read, Then each is kept in full and in order', () => {
    const long = 'あ'.repeat(400)
    expect(
      descriptionMetasOf(`<html><head>
        <meta property="og:description" name="description" content="Both &amp; one">
        <meta name="twitter:description" content="${long}">
        <meta name="Description" content="Plain">
        <meta property="og:title" content="Title">
        <meta name="keywords" content="slide-x">
      </head><body></body></html>`),
    ).toEqual(['Both & one', long, 'Plain'])
  })

  it('F47-AC53: Given description tags in the body, When the page is read, Then they are not read', () => {
    expect(
      descriptionMetasOf(`<head><meta name="description" content="Head"></head>
        <body><meta name="description" content="Body"></body>`),
    ).toEqual(['Head'])
    expect(
      descriptionMetasOf(
        '<meta name="description" content="First"><p>Comment</p><meta name="description" content="Later">',
      ),
    ).toEqual(['First'])
  })

  it('F47-AC53: Given a page with no head or only text, When it is read, Then there is no description', () => {
    expect(descriptionMetasOf('')).toEqual([])
    expect(descriptionMetasOf('slide-code in plain text')).toEqual([])
    expect(
      descriptionMetasOf('<head><meta name="description"></head>'),
    ).toEqual([])
  })
})

describe('descriptionMetasOf with noscript and template in the head', () => {
  it('F47-AC53: Given a tracking pixel in a noscript of the head, When the page is read, Then descriptions after it still count', () => {
    expect(
      descriptionMetasOf(`<html><head>
        <meta name="description" content="First">
        <noscript><img src="https://tracker.example/p.gif"><iframe src="https://gtm.example"></iframe></noscript>
        <template><div><meta name="description" content="Templated"></div></template>
        <noscript><noscript><p>deep</p></noscript><img></noscript>
        <meta property="og:description" content="After">
      </head><body><meta name="description" content="Body"></body></html>`),
    ).toEqual(['First', 'After'])
  })

  it('F47-AC53: Given a noscript in the body, When the page is read, Then nothing after the body starts counts', () => {
    expect(
      descriptionMetasOf(`<head><meta name="description" content="Head"></head>
        <body><noscript></noscript><meta name="description" content="Body"></body>`),
    ).toEqual(['Head'])
  })
})
