import { vi } from 'vitest'

// Workers AI has no local simulator: with its binding in wrangler.jsonc,
// getPlatformProxy() opens a session with Cloudflare and fails where nobody
// is logged in (CI). No test reaches Cloudflare, so every proxy starts with
// remote bindings off. `env.AI.run()` then rejects, and a test that needs an
// answer passes its own stand-in.
vi.mock('wrangler', async (importOriginal) => {
  const actual = await importOriginal<typeof import('wrangler')>()
  const getPlatformProxy: typeof actual.getPlatformProxy = (options = {}) =>
    actual.getPlatformProxy({ remoteBindings: false, ...options })
  return { ...actual, getPlatformProxy }
})
