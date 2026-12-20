import fs from 'node:fs/promises'
import { stageServiceAssets } from './service-assets.mjs'
import { writeServiceCss } from './service-css.mjs'
import { resolve } from 'node:path'
import { toSSG } from 'hono/ssg'
import { createServer } from 'vite'

const root = resolve(import.meta.dirname, '..')

/**
 * Writes the top page into outDir as index.html. Vite loads the page so
 * TSX compiles; `@/components` points at the compiled SSR templates, which
 * carry the hydration markers and register the client scripts.
 */
export async function renderHome(outDir) {
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false },
    resolve: {
      alias: {
        '@/components': resolve(root, 'dist/components'),
        '@/zero': resolve(root, 'zero'),
      },
    },
  })
  try {
    await writeServiceCss(root, server)
    await writeHelpArticles(outDir, server)
    const { legalBody } = await server.ssrLoadModule(
      '/src/legal/document-pages.tsx',
    )
    const { LEGAL_TEXTS } = await server.ssrLoadModule(
      '/src/legal/documents.ts',
    )
    const { LANGS } = await server.ssrLoadModule('/src/site/i18n.ts')
    const legalDir = resolve(outDir, '_legal')
    await fs.mkdir(legalDir, { recursive: true })
    for (const [kind, document] of Object.entries(LEGAL_TEXTS)) {
      for (const lang of LANGS) {
        await fs.writeFile(
          resolve(legalDir, kind + '-' + lang + '.txt'),
          String(legalBody(document, lang)),
        )
      }
    }
    const { homeSite } = await server.ssrLoadModule('/src/site/home-page.tsx')
    const result = await toSSG(homeSite, fs, { dir: outDir })
    if (!result.success) throw result.error
    // Hono remembers the directories it created between watch builds.
    const current = new Set(result.files.map((file) => resolve(file)))
    for await (const path of fs.glob('_home/**/*.html', { cwd: outDir })) {
      const file = resolve(outDir, path)
      if (!current.has(file)) await fs.unlink(file)
    }
    await stageServiceAssets(root)
    return result.files
  } finally {
    await server.close()
  }
}

async function writeHelpArticles(outDir, server) {
  const { HELP_CATALOG } = await server.ssrLoadModule(
    '/src/help/default-catalog.ts',
  )
  const { catalogFor } = await server.ssrLoadModule('/src/help/catalog.ts')
  const { helpNumbers } = await server.ssrLoadModule('/src/help/numbers.ts')
  const { LANGS } = await server.ssrLoadModule('/src/site/i18n.ts')
  const written = new Set()
  for (const mode of ['invitation', 'open']) {
    const numbers = helpNumbers(mode)
    for (const entry of catalogFor(HELP_CATALOG, mode)) {
      for (const lang of LANGS) {
        const dir = resolve(outDir, '_help', mode, lang, entry.aim)
        await fs.mkdir(dir, { recursive: true })
        const file = resolve(dir, entry.slug + '.txt')
        written.add(file)
        await fs.writeFile(
          file,
          String(await entry.article[lang].body(numbers)),
        )
      }
    }
  }
  for await (const path of fs.glob('_help/**/*.txt', { cwd: outDir })) {
    const file = resolve(outDir, path)
    if (!written.has(file)) await fs.unlink(file)
  }
}
