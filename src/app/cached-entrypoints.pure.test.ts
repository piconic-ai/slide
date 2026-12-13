import { expect, test } from 'vitest'
import { cachedEntrypointsOf } from './cached-entrypoints'

test('Given no execution context, When the entrypoints are read, Then there are none', () => {
  expect(cachedEntrypointsOf(undefined)).toEqual({})
  expect(cachedEntrypointsOf(undefined).ContentFiles).toBeUndefined()
})

test('Given a context whose exports hold an entrypoint, When it is read by name, Then it is that entrypoint, and the others are absent', async () => {
  const served = new Response('ok')
  const ctx = {
    exports: { CoverShots: { fetch: async () => served } },
  } as unknown as ExecutionContext
  const entrypoints = cachedEntrypointsOf(ctx)
  expect(
    await entrypoints.CoverShots?.fetch(new Request('https://x.test/')),
  ).toBe(served)
  expect(entrypoints.FacePictures).toBeUndefined()
})

test('Given a context with no exports, When the entrypoints are read, Then there are none', () => {
  expect(cachedEntrypointsOf({} as unknown as ExecutionContext)).toEqual({})
})
