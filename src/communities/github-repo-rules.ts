import { githubRepoUrlOf, repoSegmentsOf } from '../links/github-repo'
import { GITHUB_RESERVED_OWNERS } from './github-reserved-owners'

/**
 * Why a GitHub address is not a repository a community may hold: not a
 * repository page (F30-AC86), a page GitHub keeps for itself (F30-AC87), or a
 * name GitHub does not allow (F30-AC88).
 */
export type GithubRepoRefusal =
  | 'github_not_repo'
  | 'github_reserved'
  | 'github_name'
export type GithubRepoCheck =
  | Readonly<{ ok: true; url: string }>
  | Readonly<{ ok: false; reason: GithubRepoRefusal }>

/** An owner: letters, digits and `-`, 1 to 39, not starting or ending with `-`. */
export const GITHUB_OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/u
/** A repository: letters, digits, `.`, `_` and `-`, 1 to 100. */
export const GITHUB_REPO = /^[A-Za-z0-9._-]{1,100}$/u

function validRepoName(repo: string): boolean {
  return (
    GITHUB_REPO.test(repo) &&
    repo !== '.' &&
    repo !== '..' &&
    !repo.toLowerCase().endsWith('.git')
  )
}

/** Check a community link routed to a GitHub repository host (F30-AC84 to F30-AC88). */
export function checkGithubRepo(url: URL): GithubRepoCheck {
  const first = url.pathname.split('/')[1] ?? ''
  if (GITHUB_RESERVED_OWNERS.has(first.toLowerCase()))
    return { ok: false, reason: 'github_reserved' }
  const segments = repoSegmentsOf(url.pathname)
  if (!segments) return { ok: false, reason: 'github_not_repo' }
  const [owner, repo] = segments
  if (!GITHUB_OWNER.test(owner) || !validRepoName(repo))
    return { ok: false, reason: 'github_name' }
  const canonical = githubRepoUrlOf(url.href)
  return canonical === null
    ? { ok: false, reason: 'github_not_repo' }
    : { ok: true, url: canonical }
}
