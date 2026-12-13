export function databaseIdOf(config, binding = 'DB') {
  const database = config?.worker?.env?.[binding]
  if (
    database?.type !== 'd1' ||
    typeof database.id !== 'string' ||
    !database.id.trim()
  )
    throw new Error(`Missing D1 database id for binding ${binding}`)
  return database.id
}

export function rawArguments({ databaseId, persistTo, chunk }) {
  if (typeof databaseId !== 'string' || !/^[0-9a-f-]{36}$/i.test(databaseId))
    throw new Error('databaseId must be a UUID')
  // Left out, `cf` keeps its own state next to cloudflare.config.ts.
  if (
    persistTo !== undefined &&
    (typeof persistTo !== 'string' || !persistTo.trim())
  )
    throw new Error('persistTo must be non-empty')
  if (typeof chunk !== 'string' || !chunk.trim())
    throw new Error('chunk must be non-empty')
  return [
    'd1',
    'raw',
    databaseId,
    '--local',
    ...(persistTo === undefined ? [] : ['--persist-to', persistTo]),
    '--sql',
    chunk,
  ]
}

export function runChunks(chunks, run) {
  for (const [index, chunk] of chunks.entries()) {
    try {
      run(chunk, index)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      throw new Error(
        `chunk ${index + 1} of ${chunks.length} failed: ${message}`,
        { cause },
      )
    }
  }
}
