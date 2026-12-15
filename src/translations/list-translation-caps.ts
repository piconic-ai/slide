import { parseTranslationLimits } from './limits'

export function listTranslationCaps(setting: unknown) {
  const limits = parseTranslationLimits(setting)
  return limits.kind === 'on' ? limits.caps : undefined
}
