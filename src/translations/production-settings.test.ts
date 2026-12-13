import { expect, test } from 'vitest'
import { resolvedWorker } from '../test-worker-config'
import { variableOf } from '../worker-config'
import { parseTranslationLimits } from './limits'
import { parseGateway } from './workers-ai-client'

// The configuration a release ships. A typo in it would not fail anything: the
// feature would just stay off, so this reads it the way the Worker does.
const worker = await resolvedWorker('production')

test('F50-AC28: Given the translation limits in the Worker configuration, When they are read, Then translation is on', () => {
  expect(
    parseTranslationLimits(variableOf(worker, 'TRANSLATION_LIMITS')).kind,
  ).toBe('on')
})

test('F50-AC28: Given the gateway name in the Worker configuration, When it is read, Then calls go through that gateway', () => {
  expect(parseGateway(variableOf(worker, 'TRANSLATION_AI_GATEWAY'))).toEqual({
    kind: 'gateway',
    id: 'slide-translation',
  })
})
