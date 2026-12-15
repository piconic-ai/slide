import { expect, it } from 'vitest'
import config from '../cloudflare.config'

async function resolved(mode: string) {
  return (await config({ mode, command: 'build' } as never)) as never
}

it('CFC-AC3: Given the application Worker, When its Access settings are read, Then the values are the ones the operator pages trust', async () => {
  const { worker } = (await resolved('production')) as {
    worker: { env: Record<string, { value?: string }> }
  }
  expect(worker.env.ACCESS_TEAM_DOMAIN?.value).toBe(
    'https://piconic-ai.cloudflareaccess.com',
  )
  expect(worker.env.OPERATOR_ORIGIN?.value).toBe(
    'https://admin.slide.community',
  )
  expect(worker.env.ACCESS_AUD?.value).toMatch(/^[0-9a-f]{64}$/)
})
