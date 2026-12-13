import { expect, test } from 'vitest'
import { launchAddress } from './launch-address'

test('A launch address carries the viewer language and only an explicitly requested page', () => {
  const origin = 'https://version.example'
  expect(launchAddress(origin, 'ja')).toBe(origin + '/_preview/launch?lang=ja')
  expect(launchAddress(origin, 'en', 3)).toBe(
    origin + '/_preview/launch?lang=en&page=3',
  )
})
