/** Accessible names of the compact links in the SSR response, in reading order. */
export function compactCardNames(html: string) {
  return Array.from(
    html.matchAll(
      /<a\b[^>]*class="card-cover compact-slide"[^>]*aria-label="([^"]*)"[^>]*>/gu,
    ),
    (match) => match[1],
  )
}
