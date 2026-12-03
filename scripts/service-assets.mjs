import {
  cp,
  glob,
  mkdir,
  mkdtemp,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import { dirname, join } from 'node:path'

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

export const archivedAsset = (path) =>
  /(?:-[A-Za-z0-9_-]{8}\.js|\.[a-f0-9]{20}\.css)$/u.test(path)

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
    const revalidate = '  Cache-Control: public, max-age=0, must-revalidate'
    const rules = [
      "/*\n  X-Content-Type-Options: nosniff\n  Content-Security-Policy: default-src 'none'; frame-ancestors 'none'",
      ...[
        'components/assets/router.js',
        'components/assets/picture-client.js',
        ...fixedServiceFiles,
      ].map((name) => '/' + name + '\n' + revalidate),
    ]
    for await (const path of glob('**/*', { cwd: source })) {
      if (!archivedAsset(path)) continue
      rules.push(
        '/components/assets/' +
          path +
          '\n  Cache-Control: public, max-age=31536000, immutable',
      )
    }
    await writeFile(join(stage, '_headers'), rules.join('\n') + '\n')
    await rm(destination, { force: true, recursive: true })
    await rename(stage, destination)
  } finally {
    await rm(stage, { force: true, recursive: true })
  }
}

/** Archive the bytes before either Worker can start serving documents that use them. */
export async function archiveServiceAssets(
  run,
  directory = 'dist/service-assets/components/assets',
) {
  const files = []
  for await (const file of glob('**/*', { cwd: directory })) {
    if (archivedAsset(file)) files.push(file)
  }
  if (
    !files.some((file) => file.endsWith('.css')) ||
    !files.some((file) => file.endsWith('.js'))
  )
    return false
  for (const file of files.sort()) {
    const result = await run([
      'r2',
      'object',
      'put',
      'slide-service-asset-archive/' + file,
      '--file',
      join(directory, file),
      '--remote',
    ])
    if (result.code !== 0) return false
  }
  return true
}
