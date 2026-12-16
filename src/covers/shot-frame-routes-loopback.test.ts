import puppeteer from '@cloudflare/puppeteer'
import { expect, test, vi } from 'vitest'
import type { FakeBrowserBinding } from '../test-browser-setup'
import { SHOT_DEADLINE_MS } from './shot'
import { withShotFrame } from './shot-frame-routes'

const viewer = 'https://viewer.example'
const deck = 'https://deck.example'
const target = { kind: 'cover', deploymentId: 'deck' } as const
const shoot = () => new Response()

async function openShot(origin: string, send = vi.fn(async () => {})) {
  const binding: FakeBrowserBinding = { shoot }
  const browser = await puppeteer.launch(
    Object.assign(binding, { fetch: vi.fn<typeof fetch>() }),
  )
  const page = await browser.newPage()
  const createCDPSession = vi.fn(async () => ({ send }))
  Object.assign(page, { createCDPSession })
  const result = await withShotFrame(
    page,
    origin,
    deck,
    target,
    SHOT_DEADLINE_MS,
    async () => 'opened',
  )
  expect(binding.seen?.goto).toBeDefined()
  expect(result).toBe('opened')
  return { createCDPSession, send }
}

function permissionCalls(origin: string) {
  return ['localNetworkAccess', 'localNetwork', 'loopbackNetwork'].map(
    (permission) => [
      'Browser.grantPermissions',
      { origin, permissions: [permission] },
    ],
  )
}

test.each(['localhost', '127.0.0.1', '[::1]'])(
  'F50-AC169: Given a parent on %s, When the shot frame opens, Then CDP receives all three permissions in order for the parent origin',
  async (host) => {
    const origin = `http://${host}:8787`
    const { createCDPSession, send } = await openShot(origin)
    expect(createCDPSession).toHaveBeenCalledOnce()
    expect(send.mock.calls).toEqual(permissionCalls(origin))
  },
)

test.each([
  viewer,
  'https://localhost.example.com',
  'http://localhost@evil.example:8787',
  'http://localhost.:8787',
  'http://foo.localhost:8787',
  'http://0.0.0.0:8787',
  'http://127.0.0.2:8787',
])(
  'F50-AC169: Given a public parent at %s, When the shot frame opens, Then no CDP session is created and no permissions are sent',
  async (origin) => {
    const { createCDPSession, send } = await openShot(origin)
    expect(createCDPSession).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  },
)

test('F50-AC169: Given a loopback parent, When CDP rejects the first permission, Then the remaining permissions are sent and the shot frame opens', async () => {
  const origin = 'http://localhost:8787'
  const send = vi
    .fn(async () => {})
    .mockRejectedValueOnce(new Error('Unsupported permission'))
  await openShot(origin, send)
  expect(send.mock.calls).toEqual(permissionCalls(origin))
})
