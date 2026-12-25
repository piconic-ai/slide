// The Japanese characters of the service's own labels and headings, which its
// two main font files hold (scripts/build-fonts.py). Read-only. The reading is
// in scripts/ui-characters-query.mjs, where its limits are written down.
//
//   node scripts/ui-characters.mjs          how many there are
//   node scripts/ui-characters.mjs --json   { labels, headings }, for the font builder
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { filesBelow } from './route-table.mjs'
import {
  charactersOf,
  isScreen,
  japaneseWords,
} from './ui-characters-query.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The characters of every screen, as the source has them now. */
export const uiCharacters = () =>
  charactersOf(
    ['src', 'components']
      .flatMap((dir) => filesBelow(dir).map((path) => `${dir}/${path}`))
      .filter(isScreen)
      .flatMap((path) =>
        japaneseWords(path, readFileSync(join(ROOT, path), 'utf8')),
      ),
  )

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const characters = uiCharacters()
  console.log(
    process.argv.includes('--json')
      ? JSON.stringify(characters)
      : `${characters.labels.length} characters in labels, ${characters.headings.length} in headings`,
  )
}
