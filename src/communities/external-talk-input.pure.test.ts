import { expect, test } from 'vitest'
import { parseExternalTalk } from './external-talk-input'

const fields = {
  meetingUrl: 'https://group.example/nov',
  url: 'http://speaker.example/talk',
  title: 'Talk',
  presenter: '',
}

test('F46-AC5: Given an external slide, When its URL is checked, Then only HTTP(S) without credentials is accepted', () => {
  for (const url of ['http://abc.example/path', 'https://abc.example/path']) {
    expect(parseExternalTalk({ ...fields, url })).toMatchObject({
      ok: true,
      value: { url },
    })
  }
  for (const url of [
    'text',
    'ftp://example.net/t',
    'https://who:pass@example.net/t',
    'https://:pass@example.net/',
  ]) {
    expect(parseExternalTalk({ ...fields, url })).toEqual({
      ok: false,
      reason: 'url',
    })
  }
})

test('F46-AC6: Given a required title and an optional presenter, When checking their lengths, Then 100 and 50 Unicode characters respectively fit', () => {
  expect(parseExternalTalk(fields).ok).toBe(true)
  expect(
    parseExternalTalk({
      ...fields,
      title: '😀'.repeat(100),
      presenter: '😀'.repeat(50),
    }).ok,
  ).toBe(true)
  for (const title of ['', '  ', '😀'.repeat(101)])
    expect(parseExternalTalk({ ...fields, title })).toEqual({
      ok: false,
      reason: 'title',
    })
  expect(parseExternalTalk({ ...fields, presenter: '😀'.repeat(51) })).toEqual({
    ok: false,
    reason: 'presenter',
  })
})

test('F46-AC29: Given a presenter post, When checking the optional URL, Then only HTTP(S) without credentials is accepted and a slide is still required', () => {
  for (const url of [
    'http://speaker.example/notice',
    'https://social.example/@speaker/1?lang=ja',
  ]) {
    expect(
      parseExternalTalk({ ...fields, presenterPostUrl: ' ' + url + ' ' }),
    ).toMatchObject({ ok: true, value: { presenterPostUrl: url } })
  }
  for (const presenterPostUrl of [
    'ftp://media.example/p',
    'javascript:alert(1)',
    'https://alice:pw@social.example/p',
    '/post',
  ]) {
    expect(parseExternalTalk({ ...fields, presenterPostUrl })).toEqual({
      ok: false,
      reason: 'presenterPostUrl',
    })
  }
  expect(
    parseExternalTalk({ ...fields, presenterPostUrl: '  ' }),
  ).toMatchObject({ ok: true, value: { presenterPostUrl: null } })
  expect(
    parseExternalTalk({
      ...fields,
      url: '',
      presenterPostUrl: 'https://social.example/post',
    }),
  ).toEqual({ ok: false, reason: 'url' })
})
