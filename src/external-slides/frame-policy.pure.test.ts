import { expect, test } from 'vitest'
import { frameRefusal } from './frame-policy'

test.each([
  ["'none'", false],
  ["'self'", false],
  ['*', true],
  ['https:', true],
  ['https://slides.example', true],
  ['*.example', true],
  ['https://example', false],
  ['https://*.slides.example', false],
  ['https://slides.example:8443', false],
  ['https://slides.example:443', true],
  ["'none' https://slides.example", true],
])(
  'F47-AC8: Given frame-ancestors %s, When evaluating the slide viewer, Then frame permission is %s',
  (sources, allowed) => {
    const headers = new Headers({
      'content-security-policy': 'frame-ancestors ' + sources,
      'x-frame-options': 'DENY',
    })
    expect(
      frameRefusal(
        headers,
        new URL('https://source.example'),
        new URL('https://slides.example'),
      ),
    ).toBe(allowed ? null : 'frame-ancestors')
  },
)

test.each([
  [' DENY ', 'x-frame-options'],
  ['SameOrigin', 'x-frame-options'],
  ['deny, sameorigin', 'x-frame-options'],
  ['allow-from https://other.example', null],
  ['unknown', null],
  ['', null],
])(
  'F47-AC8: Given X-Frame-Options %s, When there is only report-only CSP, Then the refusal is %s',
  (options, result) => {
    expect(
      frameRefusal(
        new Headers({
          'x-frame-options': options ?? '',
          'content-security-policy-report-only': "frame-ancestors 'none'",
        }),
        new URL('https://source.example'),
        new URL('https://slides.example'),
      ),
    ).toBe(result)
  },
)

test('F47-AC8: Given multiple enforced policies, When any forbids the viewer, Then the source refuses framing', () => {
  expect(
    frameRefusal(
      new Headers({
        'content-security-policy': "frame-ancestors *, frame-ancestors 'none'",
      }),
      new URL('https://source.example'),
      new URL('https://slides.example'),
    ),
  ).toBe('frame-ancestors')
})
