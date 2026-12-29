import { execFileSync } from 'node:child_process'
import { globSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { transformWithEsbuild } from 'vite'

const inputs = [
  'components/**/!(*.test).tsx',
  'src/**/!(*.test).tsx',
  'src/site/{page-style,design-tokens,font-faces}.ts',
  'src/site/fonts.generated.json',
  'src/communities/{community-card,community-style}.ts',
  'src/maintenance/notice-band-style.ts',
  'src/share/{viewer,viewer-notice,slide-page,slide-notes,slide-opening}-style.ts',
  'src/share/slide-opening.ts',
  'src/articles/article-style.ts',
  'src/site/{home-style,open-slide-style,poster-style,poster-shape,name-width,slide-list-style,springs}.ts',
  'src/links/link-page-style.ts',
  'src/decks/slide-colours.ts',
  'src/articles/editor.css',
  'src/embed/{embed-style,code}.ts',
  'src/communities/external-viewer-style.ts',
  'src/site/account-picker.css',
  'src/site/settings.css',
  'src/auth/login.css',
  'src/decks/deck-list.css',
  'src/decks/deck-edit.css',
  'src/site/cover-wait.css',
  'src/communities/manage.css',
  'src/help/help.css',
  'src/notifications/list.css',
  'src/activity/activity.css',
  'src/operator/operator.css',
  'uno.config.ts',
]

export const serviceCssInputs = (root) =>
  globSync(inputs, { cwd: root }).map((file) => resolve(root, file))

function cssText(style) {
  const block = /^<style>([\s\S]+)<\/style>$/u.exec(String(style))
  if (!block) throw new Error('Expected a single service stylesheet')
  return block[1]
}

/** Write the asset first so a manifest never refers to a missing sheet. */
export async function writeServiceCss(root, server) {
  execFileSync(resolve(root, 'node_modules/.bin/unocss'), [], {
    cwd: root,
    stdio: 'inherit',
  })
  const [
    { pageStyle },
    { communityStyle },
    { maintenanceBandCss },
    { posterStyle },
    { slideListStyle },
    { homeStyle },
    { linkPageStyle },
    { openSlideStyle },
    { slideOpeningStyle },
    { viewerStyle },
    { slidePageStyle },
    { slideNotesStyle },
    { articleStyle },
    editor,
    login,
    deckList,
    deckEdit,
    coverWait,
    communityManagement,
    help,
    notices,
    activity,
    picker,
    settings,
    utilities,
  ] = await Promise.all([
    server.ssrLoadModule('/src/site/page-style.ts'),
    server.ssrLoadModule('/src/communities/community-style.ts'),
    server.ssrLoadModule('/src/maintenance/notice-band-style.ts'),
    server.ssrLoadModule('/src/site/poster-style.ts'),
    server.ssrLoadModule('/src/site/slide-list-style.ts'),
    server.ssrLoadModule('/src/site/home-style.ts'),
    server.ssrLoadModule('/src/links/link-page-style.ts'),
    server.ssrLoadModule('/src/site/open-slide-style.ts'),
    server.ssrLoadModule('/src/share/slide-opening-style.ts'),
    server.ssrLoadModule('/src/share/viewer-style.ts'),
    server.ssrLoadModule('/src/share/slide-page-style.ts'),
    server.ssrLoadModule('/src/share/slide-notes-style.ts'),
    server.ssrLoadModule('/src/articles/article-style.ts'),
    readFile(resolve(root, 'src/articles/editor.css'), 'utf8'),
    readFile(resolve(root, 'src/auth/login.css'), 'utf8'),
    readFile(resolve(root, 'src/decks/deck-list.css'), 'utf8'),
    readFile(resolve(root, 'src/decks/deck-edit.css'), 'utf8'),
    readFile(resolve(root, 'src/site/cover-wait.css'), 'utf8'),
    readFile(resolve(root, 'src/communities/manage.css'), 'utf8'),
    readFile(resolve(root, 'src/help/help.css'), 'utf8'),
    readFile(resolve(root, 'src/notifications/list.css'), 'utf8'),
    readFile(resolve(root, 'src/activity/activity.css'), 'utf8'),
    readFile(resolve(root, 'src/site/account-picker.css'), 'utf8'),
    readFile(resolve(root, 'src/site/settings.css'), 'utf8'),
    readFile(resolve(root, 'public/uno.css'), 'utf8'),
  ])
  const [{ designTokensCss }, operatorRules] = await Promise.all([
    server.ssrLoadModule('/src/site/design-tokens.ts'),
    readFile(resolve(root, 'src/operator/operator.css'), 'utf8'),
  ])
  const operatorCss = designTokensCss + '\n' + operatorRules
  await writeFile(
    resolve(root, 'dist/operator-css.json'),
    JSON.stringify({ css: operatorCss }),
  )
  const { fontFacesCss, nameFacesCss } = await server.ssrLoadModule(
    '/src/site/font-faces.ts',
  )
  const css = [
    fontFacesCss,
    cssText(await pageStyle),
    cssText(await communityStyle),
    maintenanceBandCss,
    cssText(await posterStyle),
    cssText(await slideListStyle),
    cssText(await homeStyle),
    cssText(await linkPageStyle),
    cssText(await viewerStyle),
    cssText(await articleStyle),
    cssText(await slidePageStyle),
    cssText(await slideNotesStyle),
    cssText(await openSlideStyle),
    cssText(await slideOpeningStyle),
    editor,
    login,
    deckList,
    deckEdit,
    coverWait,
    communityManagement,
    help,
    notices,
    activity,
    picker,
    settings,
    utilities,
  ].join('\n')
  const compact = await transformWithEsbuild(css, 'service.css', {
    loader: 'css',
    minifyWhitespace: true,
    sourcemap: false,
    target: 'esnext',
  })
  const { externalViewerCss } = await server.ssrLoadModule(
    '/src/communities/external-viewer-style.ts',
  )
  const { embedCss } = await server.ssrLoadModule('/src/embed/embed-style.ts')
  await mkdir(resolve(root, 'public/components/assets'), { recursive: true })
  const names = await writeHashedSheet(
    root,
    'names',
    'name-faces-css',
    nameFacesCss,
  )
  await Promise.all([
    // A page left open takes the next one whole when the name of this sheet
    // has changed (src/site/router-client.ts). So this one names the other, or
    // the old page would go on asking for files that are gone.
    writeHashedSheet(root, 'app', 'service-css', `${compact.code}/*${names}*/`),
    writeHashedSheet(root, 'embed', 'embed-css', embedCss),
    writeHashedSheet(
      root,
      'external-viewer',
      'external-viewer-css',
      externalViewerCss,
    ),
  ])
}

async function writeHashedSheet(root, asset, manifest, css) {
  const hash = createHash('sha256').update(css).digest('hex').slice(0, 20)
  const href = `/components/assets/${asset}.${hash}.css`
  await writeFile(resolve(root, 'public' + href), css)
  await writeFile(
    resolve(root, 'dist', manifest + '.json'),
    JSON.stringify({ href }),
  )
  return href
}
