/** Builds a polling request for an explicit selection of permitted tables. */
export function exportBody({ tables, leave, bookmark }) {
  if (!Array.isArray(tables) || !tables.length)
    throw new Error('refusing to export: no tables selected')
  // SQLite compares table names without regard to case, so the guard does too.
  const excluded = new Set(leave.map((name) => name.toLowerCase()))
  const seen = new Set()
  for (const table of tables) {
    if (typeof table !== 'string' || !table)
      throw new Error('refusing to export: a table name is not a text')
    const folded = table.toLowerCase()
    if (excluded.has(folded))
      throw new Error(`refusing to export: excluded table ${table}`)
    if (seen.has(folded))
      throw new Error(`refusing to export: duplicate table ${table}`)
    seen.add(folded)
  }
  return {
    output_format: 'polling',
    dump_options: { tables: [...tables] },
    ...(bookmark === undefined ? {} : { current_bookmark: bookmark }),
  }
}

const failed = (reason) => ({ kind: 'failed', reason })

function reportedFailure(messages) {
  const reason = messages
    .filter((message) => typeof message === 'string' && message.trim())
    .join('; ')
    .replace(/https?:\/\/\S+/gi, '[redacted]')
  return failed(reason || 'The export request failed.')
}

/** Reads the next polling decision from one D1 export response. */
export function nextStep(response) {
  if (typeof response?.success !== 'boolean' || Array.isArray(response))
    return failed('Invalid export response.')
  if (!response.success) {
    const errors = Array.isArray(response.errors) ? response.errors : []
    return reportedFailure(errors.map((error) => error?.message))
  }

  const result = response.result
  if (result?.status === 'error') return reportedFailure([result.error])
  if (result?.status === 'complete') {
    const url = result.result?.signed_url
    if (typeof url === 'string' && url.startsWith('https://'))
      return { kind: 'done', url }
    return failed('The completed export has no HTTPS URL.')
  }

  const bookmark = result?.at_bookmark
  if (typeof bookmark === 'string' && bookmark.length)
    return { kind: 'poll', bookmark }
  return failed('The export has no polling bookmark.')
}

/** Follows export bookmarks using the supplied post and sleep functions. */
export async function pollExport({ post, sleep, tables, leave, maxPolls }) {
  let bookmark
  for (let count = 0; count < maxPolls; count++) {
    if (count > 0) await sleep()
    const step = nextStep(await post(exportBody({ tables, leave, bookmark })))
    if (step.kind === 'done') return { url: step.url }
    if (step.kind === 'failed') throw new Error('export failed: ' + step.reason)
    bookmark = step.bookmark
  }
  throw new Error(`export did not finish after ${maxPolls} polls`)
}
