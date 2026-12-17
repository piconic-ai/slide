import {
  cp,
  glob,
  mkdir,
  mkdtemp,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import { archiveFiles } from './archive-upload.mjs'
import { archivedAsset, headerRules } from './service-assets-headers.mjs'

export { archivedAsset }

// Pages from older releases can still refer to these stable URLs.
export const fixedServiceFiles = [
  'article-edit.js',
  'embed.js',
  'external-viewer.js',
  'favicon.svg',
  'share.js',
  'styles.css',
  'tokens.css',
  'uno.css',
  'welcome.js',
]

/** Package only the service build; the main Worker's public/ also contains internal documents. */
export async function stageServiceAssets(root) {
  const source = join(root, 'public/components/assets')
  const destination = join(root, 'dist/service-assets')
  await mkdir(dirname(destination), { recursive: true })
  const stage = await mkdtemp(join(dirname(destination), 'service-assets-'))
  try {
    await cp(source, join(stage, 'components/assets'), { recursive: true })
    for (const name of fixedServiceFiles)
      await cp(join(root, 'public', name), join(stage, name))
    const entries = await readdir(source, {
      recursive: true,
      withFileTypes: true,
    })
    const files = entries
      .filter((entry) => entry.isFile())
      .map(({ parentPath, name }) => {
        const path = relative(source, join(parentPath, name))
        return path.split(sep).join('/')
      })
    const headers = headerRules(files, fixedServiceFiles)
    await writeFile(join(stage, '_headers'), headers)
    await rm(destination, { force: true, recursive: true })
    await rename(stage, destination)
  } finally {
    await rm(stage, { force: true, recursive: true })
  }
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Archive the bytes before either Worker can start serving documents that use them. */
export async function archiveServiceAssets(
  run,
  {
    directory = 'dist/service-assets/components/assets',
    sleep = pause,
    log = () => {},
  } = {},
) {
  const names = []
  for await (const file of glob('**/*', { cwd: directory })) {
    if (archivedAsset(file)) names.push(file)
  }
  if (
    !names.some((file) => file.endsWith('.css')) ||
    !names.some((file) => file.endsWith('.js'))
  )
    return false
  const files = []
  for (const key of names.sort()) {
    const path = join(directory, key)
    files.push({ key, path, size: (await stat(path)).size })
  }
  return archiveFiles(run, files, { sleep, log })
}
