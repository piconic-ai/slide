import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** An import or re-export whose path names the latency bench directory. */
const IMPORTS_PERF = /(?:from|import)\s*\(?\s*['"][^'"]*\/perf(?:\/[^'"]*)?['"]/

const isTest = (path) => /\.test\.|\/test-[^/]*$|\.d\.ts$/.test(path)

describe('the latency bench stays out of the service', () => {
  it('PERF-AC3: Given the source tree, When the service files and components outside src/perf are searched, Then none imports from src/perf', () => {
    const files = (root) =>
      readdirSync(join(ROOT, root), { recursive: true }).map(
        (file) => `${root}/${String(file).replaceAll('\\', '/')}`,
      )
    const found = [...files('src'), ...files('components')]
      .filter((path) => /\.tsx?$/.test(path))
      .filter((path) => !path.startsWith('src/perf/') && !isTest(path))
      .filter((path) =>
        IMPORTS_PERF.test(readFileSync(join(ROOT, path), 'utf8')),
      )
    expect(found).toEqual([])
  })

  it('PERF-AC3: Given the pattern, When it reads import forms, Then it matches a static, dynamic and re-export path and not other paths', () => {
    expect("import { a } from '../perf/latency-plan'").toMatch(IMPORTS_PERF)
    expect("const m = await import('../perf/test-latency')").toMatch(
      IMPORTS_PERF,
    )
    expect("export * from '../perf/latency-plan'").toMatch(IMPORTS_PERF)
    expect("import { a } from '../perf'").toMatch(IMPORTS_PERF)
    expect("import { a } from '../share/perfect'").not.toMatch(IMPORTS_PERF)
  })
})
