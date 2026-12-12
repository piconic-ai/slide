/** Hosts that can name a GitHub repository (F30-AC84). */
export const GITHUB_REPO_HOSTS: ReadonlySet<string> = new Set([
  'github.com',
  'www.github.com',
])

/** Read two nonempty path segments without decoding them. */
export function repoSegmentsOf(
  pathname: string,
): readonly [string, string] | null {
  const segments = pathname.replace(/\/$/u, '').split('/')
  const [root, owner, repo] = segments
  if (segments.length !== 3 || root !== '' || !owner || !repo) return null
  return [owner, repo]
}

/** The spelling used to compare related links (F30-AC85, F30-AC89). */
export function githubRepoUrlOf(href: string): string | null {
  let url: URL
  try {
    url = new URL(href)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  if (url.username || url.password || url.port) return null
  if (!GITHUB_REPO_HOSTS.has(url.hostname.replace(/\.$/u, ''))) return null
  const segments = repoSegmentsOf(url.pathname)
  if (!segments) return null
  const [owner, repo] = segments
  return `https://github.com/${owner.toLowerCase()}/${repo.toLowerCase()}`
}
