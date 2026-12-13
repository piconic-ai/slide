import { afterAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'

const platform = await getPlatformProxy<Env>({ persist: false })
afterAll(() => platform.dispose())

test('Given the test setup, When the platform proxy starts, Then the AI binding is there and refuses to run without a Cloudflare session', async () => {
  expect(platform.env.AI).toBeDefined()
  const ai = platform.env.AI as unknown as {
    run: (model: string, input: unknown) => Promise<unknown>
  }
  await expect(ai.run('@cf/none/none', {})).rejects.toThrow(/remotely/)
})
