import { expect, test } from 'vitest'
import { zodJitlessBanner } from './zod-jitless.mjs'

test('Given a chunk with zod, When generating its banner, Then it turns on jitless in the settings object zod already holds', () => {
  const chunk = {
    moduleIds: ['/src/schemas.ts', '/app/node_modules/zod/v4/core/core.js'],
  }
  const banner = zodJitlessBanner(chunk)
  const held = { postProcessor: 'kept' }
  const scope = { __zod_globalConfig: held }
  new Function('globalThis', banner)(scope)
  expect(scope.__zod_globalConfig).toBe(held)
  expect(held).toEqual({ postProcessor: 'kept', jitless: true })
  const empty = {}
  new Function('globalThis', banner)(empty)
  expect(empty).toEqual({ __zod_globalConfig: { jitless: true } })
})

test('Given a chunk without zod, When generating its banner, Then it returns an empty string', () => {
  const chunk = {
    moduleIds: ['/src/zod/helpers.ts', '/app/node_modules/zod-helper/index.js'],
  }
  expect(zodJitlessBanner(chunk)).toBe('')
})
