// Cloudflare Workers Static Assets rejected a deploy with HTTP 400 (100324)
// when the number of _headers rules exceeded this limit.
const HEADER_RULE_LIMIT = 100

export const archivedAsset = (path) =>
  /(?:-[A-Za-z0-9_-]{8}\.js|\.[a-f0-9]{20}\.css)$/u.test(path)

export function headerRules(files, fixed) {
  const revalidate = '  Cache-Control: public, max-age=0, must-revalidate'
  const rules = [
    "/*\n  X-Content-Type-Options: nosniff\n  Content-Security-Policy: default-src 'none'; frame-ancestors 'none'",
    '/components/assets/*\n  Cache-Control: public, max-age=31536000, immutable',
    // Matching rules append values, so clear the splat's value first.
    ...files
      .filter((file) => !archivedAsset(file))
      .map(
        (file) =>
          `/components/assets/${file}\n  ! Cache-Control\n${revalidate}`,
      ),
    ...fixed.map((file) => `/${file}\n${revalidate}`),
  ]
  if (rules.length > HEADER_RULE_LIMIT)
    throw new Error(
      `_headers: ${rules.length} rules exceed the limit of ${HEADER_RULE_LIMIT}`,
    )
  return rules.join('\n') + '\n'
}
