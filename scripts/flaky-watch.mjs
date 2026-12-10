import { stripVTControlCharacters } from 'node:util'

export const marker = '<!-- flaky-watch:reproduced -->'

function identifiers(text) {
  return (
    text.match(/\bF\d+-AC\d+\b|\bsrc\/(?:[\w.-]+\/)*[\w.-]+\.test\.ts\b/g) ?? []
  )
}

export function failedTestIds(logText) {
  // Failed steps also print the command line and passing tests. Vitest's
  // failure summaries name the file and the test together on a FAIL line.
  const lines = stripVTControlCharacters(logText).split('\n')
  return [
    ...new Set(
      lines.filter((line) => /(?:^|\s)FAIL\s/.test(line)).flatMap(identifiers),
    ),
  ]
}

export function matchIssue(issues, ids) {
  const wanted = new Set(ids)
  return issues.filter((issue) =>
    identifiers(`${issue.title}\n${issue.body ?? ''}`).some((id) =>
      wanted.has(id),
    ),
  )
}

export function isQuiet(lastReproducedAt, now, days) {
  return new Date(now) - new Date(lastReproducedAt) >= days * 86_400_000
}

export function lastReproduction(issue, comments) {
  return comments
    .filter((comment) => comment.body.includes(marker))
    .reduce(
      (latest, comment) =>
        comment.created_at > latest ? comment.created_at : latest,
      issue.created_at,
    )
}

export function candidateAttempts(run) {
  if (
    run.event === 'push' &&
    run.head_branch === 'main' &&
    run.conclusion === 'failure'
  )
    return [run.run_attempt]
  if (run.event === 'pull_request' && run.conclusion === 'success') {
    return Array.from({ length: run.run_attempt - 1 }, (_, i) => i + 1)
  }
  return []
}
