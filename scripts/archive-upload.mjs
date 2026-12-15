// How the service assets reach the R2 archive: which ones are still missing,
// and how they are uploaded. Every outside effect goes through `run(args)`,
// which runs `cf <args>` and resolves to `{ code, stdout }`, and through
// `sleep`, so nothing here touches the disk, the network or the clock.
//
// Asset names carry a content hash, so a name that is already archived with the
// same size is the same file: only the missing ones are uploaded.

export const ARCHIVE_BUCKET = 'slide-service-asset-archive'
export const LIST_PAGE_SIZE = 1000
export const UPLOAD_CONCURRENCY = 2
export const UPLOAD_ATTEMPTS = 3
const RETRY_DELAY_MS = 2000

/**
 * Whether `cf <args>` is a call of the archive step. The release script does not
 * print what these calls answer (a JSON document for every file put): the
 * archive step reports its own progress through `log` instead.
 */
export const isArchiveCall = (args) => args[0] === 'r2' && args[1] === 'objects'

/** The `{ key, size }` entries of one `cf r2 objects list` page, or null when stdout is not one. */
export function parseListing(stdout) {
  let page
  try {
    page = JSON.parse(stdout)
  } catch {
    return null
  }
  if (!Array.isArray(page)) return null
  const valid = page.every(
    (entry) =>
      entry !== null &&
      typeof entry === 'object' &&
      typeof entry.key === 'string' &&
      typeof entry.size === 'number',
  )
  return valid ? page.map(({ key, size }) => ({ key, size })) : null
}

async function listPage(run, startAfter) {
  const result = await run([
    'r2',
    'objects',
    'list',
    '--bucket-name',
    ARCHIVE_BUCKET,
    '--per-page',
    String(LIST_PAGE_SIZE),
    ...(startAfter === undefined ? [] : ['--start-after', startAfter]),
  ])
  return result.code === 0 ? parseListing(result.stdout) : null
}

/** Every archived name with its size, or null when the bucket cannot be listed. */
export async function listArchive(run) {
  const archived = new Map()
  let startAfter
  for (;;) {
    const page = await listPage(run, startAfter)
    if (!page) return null
    for (const { key, size } of page) archived.set(key, size)
    if (page.length < LIST_PAGE_SIZE) return archived
    startAfter = page[page.length - 1].key
  }
}

/** The files the archive does not hold yet; without a listing, every file. */
export const selectMissing = (files, archived) =>
  files.filter((file) => archived?.get(file.key) !== file.size)

/** Uploads one file, trying again after a pause when the API answers with an error. */
export async function putWithRetry(run, file, sleep) {
  for (let attempt = 1; attempt <= UPLOAD_ATTEMPTS; attempt++) {
    const result = await run([
      'r2',
      'objects',
      'put',
      file.key,
      '--bucket-name',
      ARCHIVE_BUCKET,
      '--file',
      file.path,
    ])
    if (result.code === 0) return true
    if (attempt < UPLOAD_ATTEMPTS) await sleep(RETRY_DELAY_MS * attempt)
  }
  return false
}

/** Runs `task` over `items`, `limit` at a time; stops taking new ones after a failure. */
export async function inPool(items, limit, task) {
  let next = 0
  let ok = true
  const worker = async () => {
    while (ok && next < items.length) {
      if (!(await task(items[next++]))) ok = false
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  )
  return ok
}

/**
 * Puts the files that are missing from the archive there, then reads the bucket
 * again: a put that exits 0 under another name than the one the archive Worker
 * looks up would otherwise pass. True when every file is archived under its name
 * (or, when the bucket cannot be read back, when every upload succeeded).
 */
export async function archiveFiles(run, files, { sleep, log }) {
  const archived = await listArchive(run)
  if (!archived) log('archive: the bucket could not be listed, uploading all')
  const missing = selectMissing(files, archived)
  log(`archive: ${missing.length} of ${files.length} files to upload`)
  const uploaded = await inPool(missing, UPLOAD_CONCURRENCY, async (file) => {
    const done = await putWithRetry(run, file, sleep)
    log(
      done
        ? `archive: uploaded ${file.key}`
        : `archive: could not upload ${file.key}`,
    )
    return done
  })
  if (!uploaded) return false
  if (missing.length === 0) return true
  const after = await listArchive(run)
  if (!after) {
    log('archive: the bucket could not be read back, trusting the uploads')
    return true
  }
  const absent = selectMissing(missing, after)
  for (const { key } of absent) log(`archive: not found after upload: ${key}`)
  return absent.length === 0
}
