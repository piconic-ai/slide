import { expect, test, vi } from 'vitest'
import { watchSharePage } from './viewer-share-page-client'

test('Given sharing mounts after the viewer has a page, it uses the current link and observes changes only while mounted', () => {
  const viewer = Object.assign(new EventTarget(), {
    dataset: { currentSlide: '/@reader/talk/4' },
  })
  const menu = { closest: () => viewer } as unknown as HTMLElement
  const report = vi.fn()
  const stop = watchSharePage(
    menu,
    'https://slide.example/@reader/talk',
    report,
  )
  viewer.dataset.currentSlide = '/@reader/talk'
  viewer.dispatchEvent(new Event('viewer-page-changed'))
  stop?.()
  viewer.dataset.currentSlide += '/2'
  viewer.dispatchEvent(new Event('viewer-page-changed'))
  expect(report.mock.calls).toEqual([
    ['https://slide.example/@reader/talk/4'],
    ['https://slide.example/@reader/talk'],
  ])
  expect(
    watchSharePage(
      { closest: () => null } as unknown as HTMLElement,
      'https://slide.example',
      report,
    ),
  ).toBeUndefined()
})
