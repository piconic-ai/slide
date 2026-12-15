import { expect, test } from 'vitest'
import { resolvedWorker } from '../test-worker-config'
import { variablesOf } from '../worker-config'
import { parseOperatorConfig } from './config'

/** The routes of the production Worker and its variables, from the checked-in configuration. */
async function productionSettings() {
  const worker = await resolvedWorker('production')
  const vars = variablesOf(worker) as Record<string, string | undefined>
  const patterns = [
    ...(worker.domains ?? []),
    ...(worker.triggers ?? []).flatMap(({ pattern }) => pattern ?? []),
  ]
  return { worker, vars, patterns }
}

test('F17-AC19: Given the checked-in Worker configuration, When the operator origin is parsed, Then it is usable and names a host the Worker is routed on, so that host never falls through to another app', async () => {
  const { vars, patterns } = await productionSettings()
  const config = parseOperatorConfig({
    origin: vars.OPERATOR_ORIGIN,
    teamDomain: vars.ACCESS_TEAM_DOMAIN,
    audience: vars.ACCESS_AUD,
    publicOrigin: vars.PUBLIC_ORIGIN ?? '',
    contentOrigin: vars.CONTENT_ORIGIN,
  })
  expect(config).not.toBeNull()
  expect(patterns).toContain(config?.host)
})

test('F17-AC19: Given the checked-in Worker configuration, When its routes are listed, Then every custom domain is the management host or the operator host', async () => {
  const { worker, vars } = await productionSettings()
  const known = [vars.PUBLIC_ORIGIN, vars.OPERATOR_ORIGIN].map(
    (origin) => new URL(origin ?? '').hostname,
  )
  expect((worker.domains ?? []).toSorted()).toEqual(known.toSorted())
})

test('F17-AC12: Given the checked-in Worker configuration, When Access settings are present, Then both are, and they parse', async () => {
  const { vars } = await productionSettings()
  const set = [vars.ACCESS_TEAM_DOMAIN, vars.ACCESS_AUD].filter(Boolean)
  if (set.length === 0) return
  const config = parseOperatorConfig({
    origin: vars.OPERATOR_ORIGIN,
    teamDomain: vars.ACCESS_TEAM_DOMAIN,
    audience: vars.ACCESS_AUD,
    publicOrigin: vars.PUBLIC_ORIGIN ?? '',
    contentOrigin: vars.CONTENT_ORIGIN,
  })
  expect(config?.access).not.toBeNull()
})
