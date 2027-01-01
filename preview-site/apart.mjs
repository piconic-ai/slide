// What keeps the preview site apart from production, read from the settings of both. Pure:
// a test and the deploy ask the same.

/**
 * Kinds of binding that name nothing. What they may use is counted for the whole account
 * all the same (docs/dev/preview-site.md).
 */
const NAMELESS = ['assets', 'browser', 'images', 'ai', 'version-metadata']
/** Variables whose value names something of production. */
const NAMING = [
  'PUBLIC_ORIGIN',
  'CONTENT_ORIGIN',
  'OPERATOR_ORIGIN',
  'ACCESS_AUD',
  'TRANSLATION_AI_GATEWAY',
]
/** How the stores of the preview site are named. What it is filled with takes the place of all they hold. */
const OWN_STORE = /^slide-preview(?:-|$)/
const PRODUCTION_HOST =
  /(?<!preview\.)slide\.community|(?<!-preview\.)slideusercontent\.com/

/** What names a store or a counter; null for a kind nobody has thought of yet. */
function identityOf(binding) {
  switch (binding.type) {
    case 'd1':
      return [binding.name, binding.id]
    case 'r2':
      return [binding.name]
    case 'rate-limit':
      return [binding.namespace]
    default:
      return null
  }
}

function bindingProblem(name, binding, production, taken) {
  if (NAMELESS.includes(binding.type)) return null
  if (binding.type === 'text' || binding.type === 'json') {
    const isShared =
      NAMING.includes(name) && production.env[name]?.value === binding.value
    return isShared || PRODUCTION_HOST.test(JSON.stringify(binding.value))
      ? `${name} names production`
      : null
  }
  const identity = identityOf(binding)
  if (!identity) return `${name} is a ${binding.type}, which has no rule here`
  if (binding.type !== 'rate-limit' && !OWN_STORE.test(binding.name))
    return `${name} is not a store of the preview site`
  return identity.some((part) => taken.has(part))
    ? `${name} is production's`
    : null
}

/**
 * @param {object} production the Worker in the settings of the service
 * @param {object} preview the Worker in the settings of the preview site
 * @returns {string[]} a sentence for each thing the preview site must not be deployed with
 */
export function notApart(production, preview) {
  const taken = new Set(
    Object.values(production.env).flatMap(
      (binding) => identityOf(binding) ?? [],
    ),
  )
  const problems = Object.entries(preview.env)
    .map(([name, binding]) => bindingProblem(name, binding, production, taken))
    .filter((problem) => problem !== null)
  if (preview.name !== 'slide-preview') problems.push('the name is another’s')
  if (preview.workersDev !== false || preview.previewUrls !== false)
    problems.push('Cloudflare gives it hosts that Access does not stand before')
  const hosts = [
    ...(preview.domains ?? []),
    ...(preview.triggers ?? []).map((trigger) => trigger.pattern ?? ''),
  ]
  if (hosts.length === 0 || hosts.some((host) => PRODUCTION_HOST.test(host)))
    problems.push('a host is production’s')
  if (preview.triggers?.some((trigger) => trigger.type !== 'fetch'))
    problems.push('something runs without being asked')
  if (!/^[0-9a-f]{64}$/.test(preview.env.ACCESS_AUD?.value ?? ''))
    problems.push('no application of Cloudflare Access is named')
  return problems
}
