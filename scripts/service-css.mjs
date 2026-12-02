import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

function cssText(style) {
  const block = /^<style>([\s\S]+)<\/style>$/u.exec(String(style))
  if (!block) throw new Error('Expected a single service stylesheet')
  return block[1]
}

/** Write the asset first so a manifest never refers to a missing sheet. */
export async function writeServiceCss(root, server) {
  const [
    { pageStyle },
    { communityStyle },
    { maintenanceBandStyle },
    picker,
    utilities,
  ] = await Promise.all([
    server.ssrLoadModule('/src/site/page-style.ts'),
    server.ssrLoadModule('/src/communities/community-style.ts'),
    server.ssrLoadModule('/src/maintenance/notice-band.ts'),
    readFile(resolve(root, 'src/site/account-picker.css'), 'utf8'),
    readFile(resolve(root, 'public/uno.css'), 'utf8'),
  ])
  const css = [
    cssText(await pageStyle),
    cssText(await communityStyle),
    cssText(await maintenanceBandStyle),
    picker,
    utilities,
  ].join('\n')
  const hash = createHash('sha256').update(css).digest('hex').slice(0, 20)
  const href = `/components/assets/app.${hash}.css`
  await mkdir(resolve(root, 'public/components/assets'), { recursive: true })
  await writeFile(resolve(root, 'public' + href), css)
  await writeFile(
    resolve(root, 'dist/service-css.json'),
    JSON.stringify({ href }),
  )
}
