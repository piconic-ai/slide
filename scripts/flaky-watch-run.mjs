import { execFileSync } from 'node:child_process'
import { QUARANTINE, quarantinedIssues } from './quarantine.mjs'
import {
  candidateAttempts,
  failedTestIds,
  isQuiet,
  lastReproduction,
  marker,
  matchIssue,
} from './flaky-watch.mjs'

const repo = process.env.GITHUB_REPOSITORY
function gh(...args) {
  return execFileSync('gh', args, {
    encoding: 'utf8',
    maxBuffer: 100 * 1024 * 1024,
  })
}
function api(path, ...args) {
  return gh('api', `repos/${repo}/${path}`, ...args)
}
function list(path) {
  return JSON.parse(api(path, '--paginate', '--slurp')).flat()
}
function issues(state) {
  return list(`issues?labels=flaky&state=${state}&per_page=100`).filter(
    (issue) => !issue.pull_request,
  )
}
function comments(issue) {
  return list(`issues/${issue.number}/comments?per_page=100`)
}
function comment(issue, body) {
  api(`issues/${issue.number}/comments`, '-X', 'POST', '-f', `body=${body}`)
}
function setState(issue, state) {
  api(`issues/${issue.number}`, '-X', 'PATCH', '-f', `state=${state}`)
}

// Whether the attempt failed on the commit the event's attempt ran.
function failedOnSameCommit(path, run, attempt) {
  if (attempt === run.run_attempt) return true
  const prior = JSON.parse(api(`${path}/attempts/${attempt}`))
  return prior.conclusion === 'failure' && prior.head_sha === run.head_sha
}

function record(ids, body) {
  for (const issue of matchIssue(issues('all'), ids)) {
    if (comments(issue).some((entry) => entry.body === body)) continue
    if (issue.state === 'closed') setState(issue, 'open')
    comment(issue, body)
  }
}

function reproduced(id, eventAttempt) {
  if (!/^\d+$/.test(id) || (eventAttempt && !/^\d+$/.test(eventAttempt)))
    throw Error('Invalid run or attempt')
  const path = `actions/runs/${id}`
  const run = JSON.parse(
    api(eventAttempt ? `${path}/attempts/${eventAttempt}` : path),
  )
  for (const attempt of candidateAttempts(run)) {
    if (!failedOnSameCommit(path, run, attempt)) continue
    const log = gh(
      'run',
      'view',
      id,
      '--repo',
      repo,
      '--attempt',
      String(attempt),
      '--log-failed',
    )
    const ids = failedTestIds(log)
    if (ids.length)
      record(
        ids,
        `${marker}\nCI で再現しました。 ${run.html_url}/attempts/${attempt}`,
      )
  }
}

function sweep(days) {
  if (!Number.isInteger(days) || days < 1) throw Error('Invalid quiet period')
  const now = Date.now()
  // A quarantined test fails only in a step that warns, which leaves no
  // record here; its issue stays open until the fix removes the entry.
  const held = quarantinedIssues(QUARANTINE)
  for (const issue of issues('open')) {
    if (held.has(issue.number)) continue
    if (!isQuiet(lastReproduction(issue, comments(issue)), now, days)) continue
    comment(
      issue,
      `${days} 日間再現の記録がないため閉じます。CI で再現した場合は自動で再開します。`,
    )
    setState(issue, 'closed')
  }
}

const [mode, value, attempt] = process.argv.slice(2)
if (mode === 'reproduced') reproduced(value, attempt)
else if (mode === 'sweep') sweep(Number(value ?? 7))
else throw Error('Expected reproduced <run-id> or sweep')
