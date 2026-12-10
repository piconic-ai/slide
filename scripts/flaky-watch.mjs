import { stripVTControlCharacters } from 'node:util'

export const marker = '<!-- flaky-watch:reproduced -->'

function identifiers(text) {
  return (
    text.match(/\bF\d+-AC\d+\b|\bsrc\/(?:[\w.-]+\/)*[\w.-]+\.test\.ts\b/g) ?? []
  )
}

// `gh run view --log-failed` keeps the escape byte of a colour code as the
// two characters `^[`, which stripVTControlCharacters does not remove.
const colourCode = /(?:\u001b|\^\[)\[[0-9;]*m/g

export function failedTestIds(logText) {
  // Failed steps also print the command line and passing tests. Vitest's
  // failure summaries name the file and the test together on a FAIL line.
  // A line names a test by its acceptance-criterion id when it has one, so
  // another test of the same file is not taken for it; the file stands for
  // the test only when the line carries no id.
  const lines = stripVTControlCharacters(logText)
    .replace(colourCode, '')
    .split('\n')
  return [
    ...new Set(
      lines
        .filter((line) => /(?:^|\s)FAIL\s/.test(line))
        .flatMap((line) => {
          const found = identifiers(line)
          const ids = found.filter((id) => !id.includes('/'))
          return ids.length ? ids : found
        }),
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
