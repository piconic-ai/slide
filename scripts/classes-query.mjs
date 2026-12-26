// The reading behind scripts/classes.mjs: which CSS classes the markup uses,
// which classes the stylesheets define, and how many raw form elements each
// part of the repository writes. It reads text only, never the files.
//
// What it reads, and what it does not:
// - A class is used when a `class=` or `className=` attribute holds it as a
//   string literal: "a b", {'a b'}, {`a ${x}`}, {cond ? 'a' : 'b'}. Each string
//   inside the braces counts, so `cond ? 'a' : 'b'` uses both, except a string
//   that is compared or looked up (`kind === 'text'`, `.includes('x')`). An
//   interpolation between spaces gives its literals as classes. A token touching
//   `${...}`, and a value that is only a variable, are not read; they are counted
//   as "dynamic". A literal that ends in `-` or comes before `${` (`'tone-' + c`,
//   `tone-${c}`) is a prefix: a defined class that starts with one is not called
//   unused, since it may be used that way. What follows a literal joined with
//   `+` is built at run time and not read. The attribute is read as the
//   formatter writes it, without spaces around `=`. `classList.add('x')` and
//   `querySelector('.x')` are not read, so a class only a script touches shows
//   as unused. The unused ones are looked for once more, in any string of the
//   markup and the scripts (`const className = 'x'`), and told apart: whether
//   that string is a class is for the reader to see.
// - A class is defined when a stylesheet source has it in a selector (before a
//   `{`). Names are lowercase (`a-z`, digits, `-`, `_`). Selectors written by
//   JavaScript in a style file are not read: in a .ts file only the template
//   strings are scanned, and method calls such as `.replace(` are skipped. A
//   name with a capital (`.fooBar`) is not a class here.
// - UnoCSS utilities (`flex`, `gap-2`) are generated, so they show as undefined.
// - A raw element is a tag `<button`, `<input`, `<textarea`, `<select` or
//   `<form` in the text. Comment lines and block comments are skipped.
import ts from 'typescript'
import { featureOf } from './components-query.mjs'

export const RAW_TAGS = ['button', 'input', 'textarea', 'select', 'form']

const TEST = /\.(test|spec)\.|(^|\/)test-[^/]*$|-test-support\./
const MARK = '\u0000'
const ATTRIBUTE = /(?<![\w-])class(?:Name)?=/g
const COMPARED = /(?:[!=]==?\s*|\.(?:includes|startsWith|endsWith|has)\(\s*)$/
const COMPARING = /^\s*[!=]==?/
const CONCATENATED = /^\s*\+/
const LOOKED_UP =
  /^(?:\s*,\s*(?:"[^"]*"|'[^']*'|`[^`]*`))*\s*\]\s*\.(?:includes|some|indexOf)\(/
const STRING = /"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g
const LEFTOVER = /[${}(),+?]/
const RAW = new RegExp(`<(${RAW_TAGS.join('|')})(?=[\\s/>])`, 'g')

/** True for a file whose markup is read: a .ts or .tsx file of src/ or components/, not a test. */
export function isMarkup(path) {
  return (
    /^(src|components)\/.+\.tsx?$/.test(path) &&
    !TEST.test(path) &&
    !path.endsWith('.d.ts')
  )
}

/** The part a file is counted under: a feature of src/, `components`, or `components/ui` (the registry parts). */
export function groupOf(path) {
  if (path.startsWith('components/ui/')) return 'components/ui'
  if (path.startsWith('components/')) return 'components'
  return featureOf(path) ?? 'other'
}

function withoutComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, '')
}

/** The index after the string literal that starts at `start`. */
function skipString(text, start) {
  const quote = text[start]
  let end = start + 1
  while (end < text.length && text[end] !== quote)
    end += text[end] === '\\' ? 2 : 1
  return end + 1
}

/** The index after the `{...}` expression that starts at `start`, or -1. */
function expressionEnd(text, start) {
  let depth = 0
  for (let at = start; at < text.length; at++) {
    const char = text[at]
    if (char === '"' || char === "'" || char === '`')
      at = skipString(text, at) - 1
    else if (char === '{') depth++
    else if (char === '}' && --depth === 0) return at + 1
  }
  return -1
}

/** The source text of the value an attribute holds, from just after its `=`. */
function valueAt(text, start) {
  const char = text[start]
  if (char === '"' || char === "'")
    return text.slice(start, skipString(text, start))
  if (char !== '{') return ''
  const end = expressionEnd(text, start)
  return end < 0 ? '' : text.slice(start, end)
}

/** True for a literal that is compared or looked up (`kind === 'text'`, `['a', 'b'].includes(x)`). */
function isLookedUp(before, after) {
  return COMPARED.test(before) || COMPARING.test(after) || LOOKED_UP.test(after)
}

/**
 * The string literals of a source text, except the ones it compares or looks
 * up. What follows a literal joined with `+` is built at run time: it becomes
 * one mark.
 */
function literalsOf(text) {
  const found = []
  let joined = false
  for (const match of text.matchAll(STRING)) {
    const before = text.slice(0, match.index)
    const after = text.slice(match.index + match[0].length)
    if (joined) {
      if (found.at(-1) !== MARK) found.push(MARK)
    } else if (!isLookedUp(before, after)) {
      found.push(match[1] ?? match[2] ?? match[3])
      joined = CONCATENATED.test(after)
    }
  }
  return found
}

/** An interpolation that stands alone between spaces gives its literals as classes; one that touches a name leaves a mark. */
function expandStandalone(string) {
  return string
    .replace(
      /(^|\s)\$\{([^{}]*)\}(?=\s|$)/g,
      (_, space, inner) => space + (literalsOf(inner).join(' ') || MARK),
    )
    .replace(/\$\{[^{}]*\}/g, MARK)
}

function tokensOf(value) {
  return literalsOf(value).flatMap((string) =>
    expandStandalone(string).split(/\s+/).filter(Boolean),
  )
}

/** The part of a token that is known before run time ('' if none), or null for a whole class. */
function prefixOf(token) {
  const at = token.indexOf(MARK)
  if (at >= 0) return token.slice(0, at)
  return token.endsWith('-') ? token : null
}

/**
 * The classes the attributes of a text use, one entry per use, the prefixes of
 * the classes built at run time, and how many values or tokens could not be
 * read: { names: string[], prefixes: string[], dynamic: number }.
 */
export function usedClasses(text) {
  const source = withoutComments(text)
  const names = []
  const prefixes = []
  let dynamic = 0
  for (const match of source.matchAll(ATTRIBUTE)) {
    const value = valueAt(source, match.index + match[0].length)
    const tokens = tokensOf(value)
    if (value.startsWith('{') && tokens.length === 0) dynamic++
    for (const token of tokens) {
      const prefix = prefixOf(token)
      if (prefix) prefixes.push(prefix)
      if (prefix !== null || LEFTOVER.test(token)) dynamic++
      else names.push(token)
    }
  }
  return { names, prefixes, dynamic }
}

/** The CSS of a source: the template strings of a .ts style file (its JavaScript is left out), or the whole text of a .css file. */
function styleText(text, whole) {
  const flat = text
    .replace(/\$\{[^{}]*\}/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
  if (whole) return flat
  return [...flat.matchAll(/`([^`]*)`/g)].map((match) => match[1]).join('\n')
}

/** The class names a stylesheet source has in its selectors; `whole` reads the whole text (a .css file) and not only its template strings. */
export function definedClasses(text, whole = false) {
  const names = new Set()
  for (const [, selector] of styleText(text, whole).matchAll(/([^{}]*)\{/g))
    for (const match of selector.matchAll(/(?<!["'/])\.([a-zA-Z_][\w-]*)/g)) {
      const next = selector[match.index + match[0].length]
      if (/^[a-z_][a-z0-9_-]*$/.test(match[1]) && next !== '(')
        names.add(match[1])
    }
  return names
}

/** How many raw elements of each tag a text writes: { button: 2, form: 1 }. */
export function rawElements(text) {
  const counts = {}
  for (const [, tag] of withoutComments(text).matchAll(RAW))
    counts[tag] = (counts[tag] ?? 0) + 1
  return counts
}

function addUse(classes, name, path) {
  const entry = classes.get(name) ?? { uses: 0, files: new Map() }
  entry.uses++
  entry.files.set(path, (entry.files.get(path) ?? 0) + 1)
  classes.set(name, entry)
}

/**
 * The report of files { path, text } (markup), styles { path, text } (the
 * sources of the stylesheet) and the scripts that are no markup:
 * { classes: Map<name, { uses, files: Map<path, n> }>, defined: Map<name, path[]>,
 *   prefixes: Set<string>, raw: Map<path, { tag: n }>, dynamic, texts }
 */
export function buildReport(markup, styles, scripts = []) {
  const classes = new Map()
  const raw = new Map()
  const prefixes = new Set()
  let dynamic = 0
  for (const { path, text } of markup) {
    const used = usedClasses(text)
    for (const name of used.names) addUse(classes, name, path)
    for (const prefix of used.prefixes) prefixes.add(prefix)
    dynamic += used.dynamic
    const counts = rawElements(text)
    if (Object.keys(counts).length > 0) raw.set(path, counts)
  }
  const defined = new Map()
  for (const { path, text } of styles)
    for (const name of definedClasses(text, path.endsWith('.css')))
      defined.set(name, [...(defined.get(name) ?? []), path])
  const texts = [...markup, ...scripts].filter(
    ({ path }) => !styles.some((style) => style.path === path),
  )
  return { classes, defined, prefixes, raw, dynamic, texts }
}

const byName = (a, b) => a.localeCompare(b)

/** Used but defined in no stylesheet source, most used first. */
export function undefinedClasses(report) {
  return [...report.classes.keys()]
    .filter((name) => !report.defined.has(name))
    .sort(
      (a, b) =>
        report.classes.get(b).uses - report.classes.get(a).uses || byName(a, b),
    )
}

/** Defined, used by no literal attribute, and not starting with a prefix built at run time. */
export function unusedClasses(report) {
  const built = (name) =>
    [...report.prefixes].some(
      (prefix) => /^.+[-_]$/.test(prefix) && name.startsWith(prefix),
    )
  return [...report.defined.keys()]
    .filter((name) => !report.classes.has(name) && !built(name))
    .sort(byName)
}

/** The words of the strings of a source, and whether the line of one speaks of a class. */
function wordsOfStrings({ path, text }) {
  const words = new Map()
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest)
  const visit = (node) => {
    if (ts.isLiteralExpression(node) || ts.isTemplateLiteralToken(node)) {
      const start = text.lastIndexOf('\n', node.getStart(source)) + 1
      const speaks = /class/i.test(text.slice(start, node.end))
      for (const word of node.text.split(/[^\w-]+/))
        words.set(word, words.get(word) || speaks)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return words
}

/**
 * The files where a string holds each of the names as a word, the ones that
 * speak of a class on that line first: Map<name, path[]>.
 */
export function filesNaming(report, names) {
  const files = report.texts.map((file) => [file.path, wordsOfStrings(file)])
  return new Map(
    names.map((name) => [
      name,
      files
        .filter(([, words]) => words.has(name))
        .sort(([a, x], [b, y]) => y.get(name) - x.get(name) || byName(a, b))
        .map(([path]) => path),
    ]),
  )
}

/** Used exactly once. */
export function onceClasses(report) {
  return [...report.classes]
    .filter(([, entry]) => entry.uses === 1)
    .map(([name]) => name)
    .sort(byName)
}

/** The most used classes first. */
export function topClasses(report, count) {
  return [...report.classes]
    .sort(([a, x], [b, y]) => y.uses - x.uses || byName(a, b))
    .slice(0, count)
    .map(([name]) => name)
}

/** The raw elements of each part: Map<group, { tag: n }>, groups in name order. */
export function rawByGroup(report) {
  const groups = new Map()
  for (const [path, counts] of report.raw) {
    const group = groups.get(groupOf(path)) ?? {}
    for (const [tag, count] of Object.entries(counts))
      group[tag] = (group[tag] ?? 0) + count
    groups.set(groupOf(path), group)
  }
  return new Map([...groups].sort(([a], [b]) => byName(a, b)))
}

function table(rows) {
  const widths = rows[0].map((_, column) =>
    Math.max(...rows.map((row) => String(row[column]).length)),
  )
  return rows
    .map((row) =>
      row
        .map((cell, column) =>
          column === 0
            ? String(cell).padEnd(widths[column])
            : String(cell).padStart(widths[column]),
        )
        .join('  ')
        .trimEnd(),
    )
    .join('\n')
}

/** The totals, then the raw elements of each part. */
export function summaryText(report) {
  const groups = rawByGroup(report)
  const total = (tag) =>
    [...groups.values()].reduce((sum, counts) => sum + (counts[tag] ?? 0), 0)
  const rows = [
    ['', ...RAW_TAGS],
    ...[...groups].map(([group, counts]) => [
      group,
      ...RAW_TAGS.map((tag) => counts[tag] ?? 0),
    ]),
    ['total', ...RAW_TAGS.map(total)],
  ]
  const facts = [
    `classes   used ${report.classes.size} (once ${onceClasses(report).length})`,
    `          defined ${report.defined.size}`,
    `          undefined ${undefinedClasses(report).length}, unused ${unusedClasses(report).length}`,
    `          dynamic values not read ${report.dynamic}`,
  ]
  return [
    ...facts,
    '',
    'raw elements per part (components/ui is the registry parts, which write them on purpose):',
    table(rows),
  ].join('\n')
}

function filesText(entry) {
  return [...entry.files]
    .sort(([a, x], [b, y]) => y - x || byName(a, b))
    .map(([path, count]) => `  ${path}: ${count}`)
    .join('\n')
}

/** The classes in `names` with their uses, the file that uses them most, and where they are defined. */
export function listText(report, names, title) {
  if (names.length === 0) return `${title}: none`
  const rows = names.map((name) => {
    const entry = report.classes.get(name)
    const [first] = entry ? [...entry.files.keys()] : []
    return [
      name,
      entry?.uses ?? 0,
      entry?.files.size ?? 0,
      first ?? report.defined.get(name)[0],
    ]
  })
  return [
    `${title} (${names.length}); columns: uses, files, first file`,
    table(rows),
  ].join('\n')
}

/** The unused classes: those that no string names, then those that one does, and where. */
export function unusedText(report) {
  const names = unusedClasses(report)
  const named = [...filesNaming(report, names)].flatMap(([name, files]) =>
    files.length > 0 ? [[name, files.length, files[0]]] : [],
  )
  const told = new Set(named.map(([name]) => name))
  return [
    listText(
      report,
      names.filter((name) => !told.has(name)),
      'defined, and named nowhere',
    ),
    '',
    `defined, and named by a string that is no class attribute (${named.length}); see there before dropping one; columns: files, first file`,
    ...(named.length > 0 ? [table(named)] : []),
  ].join('\n')
}

/** One class: where it is used and where it is defined. */
export function classText(report, name) {
  const entry = report.classes.get(name)
  const defined = report.defined.get(name)
  return [
    `${name}: used ${entry?.uses ?? 0} times in ${entry?.files.size ?? 0} files; ${
      defined ? `defined in ${defined.join(', ')}` : 'defined nowhere'
    }`,
    entry ? filesText(entry) : '',
  ]
    .filter(Boolean)
    .join('\n')
}

/** The files with raw elements (of one tag, or any), most first. */
export function rawText(report, tag) {
  const rows = [...report.raw]
    .map(([path, counts]) => [
      path,
      tag
        ? (counts[tag] ?? 0)
        : Object.values(counts).reduce((a, b) => a + b, 0),
    ])
    .filter(([, count]) => count > 0)
    .sort(([a, x], [b, y]) => y - x || byName(a, b))
  if (rows.length === 0) return `no raw ${tag ? `<${tag}>` : 'elements'}`
  const sum = rows.reduce((total, [, count]) => total + count, 0)
  return [
    `raw ${tag ? `<${tag}>` : 'elements'}: ${sum} in ${rows.length} files`,
    table(rows),
  ].join('\n')
}

/** The class a word names: an exact name (a leading dot is allowed), or the one name that contains it. */
export function findClass(report, word) {
  const name = word.replace(/^\./, '')
  const all = new Set([...report.classes.keys(), ...report.defined.keys()])
  if (all.has(name)) return name
  const found = [...all].filter((candidate) => candidate.includes(name))
  if (found.length === 1) return found[0]
  if (found.length === 0) throw new Error(`no class named "${name}"`)
  throw new Error(
    `"${name}" matches ${found.length} classes: ${found.sort(byName).slice(0, 8).join(', ')}${found.length > 8 ? ', ...' : ''}`,
  )
}
