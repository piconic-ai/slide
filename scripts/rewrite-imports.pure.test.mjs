import { describe, expect, it } from 'vitest'
import { rewriteImports } from './rewrite-imports.mjs'

const moved = {
  from: 'src/forms/index.tsx',
  to: 'src/forms/shared.ts',
  names: ['value', 'Item'],
}

function rewrite(text, filePath = 'src/test.ts') {
  return rewriteImports({ text, filePath, moved })
}

describe('rewriteImports', () => {
  it('Given named imports and re-exports, when aliases and types are used, then the original names determine the rewrite', () => {
    const text = `import { value as v, type Item } from "./forms"
export type { Item as Other } from './forms/index.tsx'
export * from './forms/index'`
    expect(rewrite(text)).toEqual({
      text: `import { value as v, type Item } from "./forms/shared"
export type { Item as Other } from './forms/shared'
export * from './forms/shared'`,
      conflicts: [],
    })
  })

  it('Given dynamic imports and Vitest calls, when rewritten from a sibling directory, then only module arguments change', () => {
    const text = `await import('../forms')
vi.mock('../forms', () => '../forms')
vi.doMock('../forms/index')
vi.importActual<typeof X>('../forms/index.js')`
    expect(rewrite(text, 'src/tests/a.ts').text)
      .toBe(`await import('../forms/shared')
vi.mock('../forms/shared', () => '../forms')
vi.doMock('../forms/shared')
vi.importActual<typeof X>('../forms/shared')`)
  })

  it('Given an mjs file beside the index, when importing the directory, then the new path starts with ./', () => {
    expect(rewrite("vi.mock('./')", 'src/forms/a.mjs').text).toBe(
      "vi.mock('./shared')",
    )
  })

  it('Given other files, packages and ordinary strings, when scanned, then they stay unchanged', () => {
    const text = `import { value } from './elsewhere'
export * from 'src/forms'
other.mock('./forms')
// import('./forms')
const path = './forms'`
    expect(rewrite(text)).toEqual({ text, conflicts: [] })
  })

  it('Given mixed declarations, when rewritten, then each conflict retains the whole declaration and reports the missing names', () => {
    const text = `// routes
import { value, forms as app, x } from './forms'
export { forms } from './forms'
import { value } from './forms'`
    expect(rewrite(text)).toEqual({
      text: text.replace(
        "import { value } from './forms'",
        "import { value } from './forms/shared'",
      ),
      conflicts: [
        { line: 2, names: ['forms', 'x'] },
        { line: 3, names: ['forms'] },
      ],
    })
  })
})
