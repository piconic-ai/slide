/**
 * Accessible names of the covers of a list in the SSR response, in reading
 * order, whichever look the list has.
 */
export function compactCardNames(html: string) {
  return Array.from(
    html.matchAll(
      /<a\b[^>]*class="card-cover compact-slide(?: slide)?"[^>]*aria-label="([^"]*)"[^>]*>/gu,
    ),
    (match) => match[1],
  )
}
