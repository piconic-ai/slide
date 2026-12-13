export function mentionsWrangler(text) {
  return /wrangler/i.test(text)
}

export function unexpectedMentions(found, known) {
  const foundPaths = new Set(found)
  const knownPaths = new Set(known)
  return {
    added: [...foundPaths].filter((path) => !knownPaths.has(path)).sort(),
    stale: [...knownPaths].filter((path) => !foundPaths.has(path)).sort(),
  }
}
