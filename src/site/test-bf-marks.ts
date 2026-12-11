const commentOrStartTag =
  /<!--[\s\S]*?-->|<[a-zA-Z][\w:.-]*(?:[^<>"']|"[^"]*"|'[^']*')*>/gu
const attribute =
  /[\t\n\f\r ]+([^\s"'=<>/]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?/gu
const markName = /^(?:bf|bf-s|bf-c|data-key(?:-\d+)?)$/u

/**
 * Removes BarefootJS scope, slot, condition and key attributes and marker comments.
 * Keeps client data such as bf-p, bf-r and bf-region. Client scope IDs are removed
 * too, so tests asserting those IDs must compare the original HTML.
 */
export function withoutBfMarks(html: string): string {
  return html.replace(commentOrStartTag, (markup) => {
    if (markup.startsWith('<!--')) {
      return markup.startsWith('<!--bf') || markup === '<!--/-->' ? '' : markup
    }
    return markup.replace(attribute, (token, name: string) =>
      markName.test(name) ? '' : token,
    )
  })
}

/** For tests that read the markup of a part that is a client component. */
export function withoutClientData(html: string): string {
  return withoutBfMarks(html).replace(commentOrStartTag, (markup) =>
    markup.startsWith('<!--')
      ? markup
      : markup.replace(attribute, (token, name: string) =>
          name === 'bf-p' || name === 'bf-r' ? '' : token,
        ),
  )
}
