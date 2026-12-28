// Counts the CSS classes the markup uses and the raw form elements it writes,
// and sets the classes against the stylesheets. Read-only. The reading is in
// scripts/classes-query.mjs, where its limits are written down.
//
//   node scripts/classes.mjs                  totals, then the raw elements of each part
//   node scripts/classes.mjs <class>          where one class is used and defined (a part of the name is enough when only one matches)
//   node scripts/classes.mjs --raw [<tag>]    the files that write raw elements, most first; <tag> is button, input, textarea, select or form
//   node scripts/classes.mjs --top [<n>]      the n most used classes (30 by default)
//   node scripts/classes.mjs --undefined      used, but defined in no stylesheet source (UnoCSS utilities show here too)
//   node scripts/classes.mjs --unused         defined, but used by no literal class attribute; the ones a string names are listed apart
//   node scripts/classes.mjs --once           used exactly once
//
// Markup is every .ts and .tsx file of src/ and components/ that is not a
// test. The stylesheet sources are the style files that scripts/service-css.mjs
// builds into the service CSS; the generated UnoCSS output is not read.
import { readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { filesBelow } from './route-table.mjs'
import { serviceCssInputs } from './service-css.mjs'
import {
  RAW_TAGS,
  buildReport,
  classText,
  findClass,
  isMarkup,
  listText,
  onceClasses,
  rawText,
  summaryText,
  topClasses,
  undefinedClasses,
  unusedText,
} from './classes-query.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const HELP = readFileSync(fileURLToPath(import.meta.url), 'utf8')
  .split('\n')
  .filter((line) => line.startsWith('//'))
  .map((line) => line.slice(3))
  .join('\n')

const read = (path) => ({ path, text: readFileSync(join(ROOT, path), 'utf8') })

/** The report of the repository's markup and stylesheet sources. */
export function loadReport() {
  const markup = [
    ...filesBelow('src').map((path) => `src/${path}`),
    ...filesBelow('components').map((path) => `components/${path}`),
  ].filter(isMarkup)
  const styles = serviceCssInputs(ROOT)
    .map((path) => relative(ROOT, path))
    .filter((path) => !path.endsWith('.tsx') && path !== 'uno.config.ts')
  return buildReport(markup.map(read), styles.map(read), [
    read('public/share.js'),
  ])
}

function checkArguments(argv) {
  const [first, second] = argv
  const lists = ['--undefined', '--unused', '--once']
  if (argv.length === 0 || (argv.length === 1 && !first.startsWith('-'))) return
  if (argv.length === 1 && lists.includes(first)) return
  if (['--raw', '--top'].includes(first) && argv.length <= 2) {
    if (first === '--raw' && second && !RAW_TAGS.includes(second))
      throw new Error(`<tag> is one of ${RAW_TAGS.join(', ')}`)
    if (first === '--top' && second && !/^[1-9]\d*$/.test(second))
      throw new Error('--top takes a number')
    return
  }
  throw new Error(`unknown arguments: ${argv.join(' ')}. See --help.`)
}

/**
 * The text a command line prints; throws an Error with the message to print.
 * The report is read from the files unless one is given (a test reads it once).
 */
export function run(argv, loaded) {
  if (argv.includes('-h') || argv.includes('--help')) return HELP
  checkArguments(argv)
  const report = loaded ?? loadReport()
  const [first, second] = argv
  if (first === '--undefined')
    return listText(report, undefinedClasses(report), 'used but not defined')
  if (first === '--unused') return unusedText(report)
  if (first === '--once')
    return listText(report, onceClasses(report), 'used once')
  if (first === '--raw') return rawText(report, second)
  if (first === '--top')
    return listText(
      report,
      topClasses(report, Number(second ?? 30)),
      'most used',
    )
  if (first) return classText(report, findClass(report, first))
  return summaryText(report)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    console.log(run(process.argv.slice(2)))
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
