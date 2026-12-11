// Skip nested delay expressions to find the end of the timer's argument list.
function endsWithDelay(source) {
  const delimiters =
    /"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`|[()[\]{},]/g
  let depth = 0
  for (const match of source.matchAll(delimiters)) {
    const token = match[0]
    if (depth === 0 && (token === ',' || token === ')')) {
      return /^,?\s*\)\s*,?\s*\)/.test(source.slice(match.index))
    }
    if ('([{'.includes(token)) depth++
    if (')]}'.includes(token)) depth--
  }
  return false
}

/** How many fixed sleeps a test source contains. */
export function fixedSleeps(source) {
  // Keep quoted source (including route globs and page scripts) intact.
  const tokens =
    /"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g
  const code = source.replace(tokens, (token) =>
    token.startsWith('/') ? ' ' : token,
  )
  const waits = /\bwaitForTimeout\s*\(/g
  const timers =
    /\bnew\s+Promise\s*(?:<[^<>]*>\s*)?\(\s*(?:\(\s*([$\w]+)\s*\)|([$\w]+))\s*=>\s*setTimeout\s*\(\s*\1\2\s*,/g
  const sleeps = [...code.matchAll(timers)].filter((match) =>
    endsWithDelay(code.slice(match.index + match[0].length)),
  )
  return [...code.matchAll(waits)].length + sleeps.length
}
