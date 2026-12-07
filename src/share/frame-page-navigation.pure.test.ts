import { expect, test } from 'vitest'
import { framePageRequest } from './frame-page-navigation'
test.each([
  ['https://slides.example/show', undefined],
  ['about:blank', 'https://slides.example'],
])(
  'F48-AC27 Given frame %s, when choosing a page, then message and fallback target the same page and origin',
  (address, origin) => {
    expect(framePageRequest(address, origin, 12, 4)).toEqual({
      origin: 'https://slides.example',
      message: { type: 'slide:open', page: 12, id: 4 },
      fallback: 'https://slides.example/#12',
    })
  },
)
