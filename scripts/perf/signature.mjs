import { subresources } from '../load/html-resources.mjs'

/**
 * @typedef {{ status: number, title: string | null, headings: string[], links: number, resources: number, visit?: Record<string, number> }} Signature
 * @typedef {{ ok: true } | { ok: false, differences: string[] }} Check
 */

/**
 * @param {{ status: number, html: unknown, url: string }} response
 * @returns {Signature}
 */
export function signatureOf({ status, html, url }) {
  if (typeof html !== 'string') throw new TypeError('html must be a string')

  const title = /<title(?:\s[^>]*)?>([\s\S]*?)<\/title\s*>/i.exec(html)
  const headings = []
  for (const match of html.matchAll(
    /<(h[12])(?:\s[^>]*)?>([\s\S]*?)<\/\1\s*>/gi,
  )) {
    headings.push(
      match[2]
        .replace(/<[^>]*>/g, '')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    if (headings.length === 5) break
  }

  return {
    status,
    title: title?.[1].trim() ?? null,
    headings,
    links:
      html.match(/<a(?=\s)(?:[^>"']|"[^"]*"|'[^']*')*?\shref\s*=/gi)?.length ??
      0,
    resources: subresources(html, url).length,
  }
}

/**
 * @param {readonly { name: string, status: number | null }[]} records
 * @returns {Record<string, number>}
 */
export function visitShape(records) {
  const counts = new Map()
  for (const { name } of records) {
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return Object.fromEntries(
    [...counts.keys()].sort().map((name) => [name, counts.get(name)]),
  )
}

/**
 * @param {Signature} baseline
 * @param {Signature} actual
 * @returns {Check}
 */
export function compareSignatures(baseline, actual) {
  const differences = []
  for (const key of /** @type {const} */ ([
    'status',
    'title',
    'headings',
    'links',
    'resources',
    'visit',
  ])) {
    const before = JSON.stringify(baseline[key])
    const after = JSON.stringify(actual[key])
    if (before !== after) differences.push(key + ': ' + before + ' -> ' + after)
  }
  return differences.length ? { ok: false, differences } : { ok: true }
}

/**
 * @param {readonly { name: string, status: number | null }[]} records
 * @returns {Check}
 */
export function checkVisit(records) {
  if (!records.length) return { ok: false, differences: ['no requests'] }
  const differences = records
    .filter(({ status }) => status !== 200)
    .map(({ name, status }) => name + ': ' + status)
  return differences.length ? { ok: false, differences } : { ok: true }
}
