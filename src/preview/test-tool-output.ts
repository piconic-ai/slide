import { readdir, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'

// Slides built by real tools, kept as they came out of the tool
// (scripts/fixtures/tools/<tool>/, with the source and how to rebuild).
// The viewer's page handling is checked on them, not on a hand-written
// imitation of what a tool does (issue 694). The tests are in the
// real-tools*.browser.test.ts files, one for each thing a reader does.
export const TOOLS_DIR = 'scripts/fixtures/tools'

/** Every file of a built tool output, by its path in the upload. */
export async function readBuilt(dir: string): Promise<Map<string, Buffer>> {
  const files = new Map<string, Buffer>()
  const walk = async (current: string) => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const path = join(current, entry.name)
      if (entry.isDirectory()) await walk(path)
      else
        files.set(
          relative(dir, path).split(sep).join('/'),
          await readFile(path),
        )
    }
  }
  await walk(dir)
  return files
}

/** What each tool's page 3 and page 4 show, by the word in the source. */
export const TOOLS = [
  {
    slug: 'peitho',
    dir: 'peitho',
    shown: 'body',
    // peitho keeps the page in the query (?slide=N).
    acs: 'F03-AC4, F03-AC143, F03-AC174',
    three: 'charlie',
    four: 'delta',
    // The query numbers its pages alone, so no total is told.
    total: null,
  },
  // One HTML file holding every page; the page on show is marked.
  {
    slug: 'marp',
    dir: 'marp',
    shown: '.bespoke-marp-active section',
    // Marp keeps the page in the fragment (#N), the form the service reads first.
    acs: 'F03-AC4, F03-AC143',
    three: 'charlie',
    four: 'delta',
    total: '5',
  },
]

export const SURAIDO = [
  { slug: 'suraido', dir: 'suraido', apart: [] },
  // The same output without the class of its built-in layout (<Pad>): its
  // own elements carry no class of its name, as slides that write plain HTML
  // do not (the bundle's one word of it is changed; nothing else is).
  { slug: 'suraido-plain', dir: 'suraido', apart: [], plain: true },
]

export const SLIDEV = [
  // `_redirects` is left out of the upload until the service takes a build
  // with it as it is (issue 710); it is no part of what is checked here.
  { slug: 'slidev', dir: 'slidev', apart: ['_redirects'] },
]

/**
 * reveal.js outputs, each as a slide of its own (the variants of
 * scripts/fixtures/tools/revealjs). They differ in how the page initializes
 * reveal.js: its defaults, which do not write the address; `hash: true`,
 * which writes it from 0; `hashOneBasedIndex: true`, which counts from 1.
 */
export const REVEAL = [
  { slug: 'revealjs', dist: 'dist', acs: 'F03-AC187, F03-AC188' },
  {
    slug: 'revealjs-hash',
    dist: 'dist-hash',
    acs: 'F03-AC187, F03-AC188, F03-AC189',
  },
  {
    slug: 'revealjs-one-based',
    dist: 'dist-one-based',
    acs: 'F03-AC187, F03-AC188, F03-AC189',
  },
  { slug: 'revealjs-fragments', dist: 'dist-fragments', acs: 'F03-AC190' },
  // Slides one above the other: [1, 3, 1] and [2, 1, 2] slides per column.
  { slug: 'revealjs-vertical', dist: 'dist-vertical', acs: 'F03-AC199' },
  {
    slug: 'revealjs-vertical-edges',
    dist: 'dist-vertical-edges',
    acs: 'F03-AC199',
  },
]

export const ALL_TOOLS = [...TOOLS, ...SURAIDO, ...REVEAL, ...SLIDEV]

/** The files of a tool's built output, as they are put up. */
export async function builtOf(tool: {
  dir?: string
  dist?: string
  apart?: string[]
  plain?: boolean
}) {
  const dir = tool.dist ? `revealjs/${tool.dist}` : `${tool.dir}/dist`
  const built = await readBuilt(join(TOOLS_DIR, dir))
  for (const path of tool.apart ?? []) built.delete(path)
  if (tool.plain) {
    for (const [path, bytes] of built)
      if (path.endsWith('.js'))
        built.set(
          path,
          Buffer.from(bytes.toString().replaceAll('suraido-pad', 'pad-plain')),
        )
  }
  return built
}

/** The tools whose page the service reads in their own way. */
export const OPENS_AT_THREE = [
  ['suraido.js', 'suraido'],
  ['reveal.js', 'revealjs'],
  ['Slidev', 'slidev'],
]
