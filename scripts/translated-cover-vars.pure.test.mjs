import { expect, it } from 'vitest'
import { devVars } from './dev-vars.mjs'

it('F50-AC239: Given both development flag names, When variables are read, Then only the translated cover flag is forwarded', () => {
  const legacy = { SLIDE_DEV_ENGLISH_COVER_SHOTS: 'on' }
  expect(devVars(legacy)).toEqual({})
  expect(devVars({ SLIDE_DEV_TRANSLATED_COVER_SHOTS: 'on' })).toEqual({
    TRANSLATED_COVER_SHOTS: 'on',
  })
  const both = { ...legacy, SLIDE_DEV_TRANSLATED_COVER_SHOTS: 'off' }
  expect(devVars(both)).toEqual({ TRANSLATED_COVER_SHOTS: 'off' })
})
