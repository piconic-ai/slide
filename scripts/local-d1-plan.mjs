/**
 * The first non-blank state directory given. There is no default: the dev
 * server and the scripts must read and write the same local database, and a
 * silent default would write into one the server never sees.
 */
export function stateDirectoryOf(...candidates) {
  const found = candidates.find((c) => typeof c === 'string' && c.trim())
  if (found === undefined)
    throw new Error(
      'SLIDE_PERSIST_TO is not set: pass the state directory the dev server uses',
    )
  return found
}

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

function validateLocalTarget(databaseId, persistTo) {
  if (typeof databaseId !== 'string' || !/^[0-9a-f-]{36}$/i.test(databaseId))
    throw new Error('databaseId must be a UUID')
  if (typeof persistTo !== 'string' || !persistTo.trim())
    throw new Error('persistTo must be non-empty')
}

export function migrationsArguments({ databaseId, persistTo }) {
  validateLocalTarget(databaseId, persistTo)
  return [
    'd1',
    'migrations',
    'apply',
    databaseId,
    '--local',
    '--persist-to',
    persistTo,
  ]
}

export function rawArguments({ databaseId, persistTo, chunk }) {
  validateLocalTarget(databaseId, persistTo)
  if (typeof chunk !== 'string' || !chunk.trim())
    throw new Error('chunk must be non-empty')
  return [
    'd1',
    'raw',
    databaseId,
    '--local',
    '--persist-to',
    persistTo,
    `--sql=${chunk}`,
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
