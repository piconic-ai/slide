import { describe, expect, it } from 'vitest'
import {
  buildGraph,
  componentId,
  componentOf,
  featureOf,
  findComponent,
  findFeature,
  sharedText,
  summaryText,
  treeText,
  usesText,
} from './components-query.mjs'

const file = (path, text = '') => ({ path, text })
const FILES = [
  file('components/Notice.tsx', 'export const Notice = () => null'),
  file(
    'components/Card.tsx',
    "'use client'\nimport { Notice } from './Notice'\nimport { Button } from '@/components/ui/button'",
  ),
  file(
    'components/ui/button/index.tsx',
    "'use client'\nexport const Button = () => null",
  ),
  file(
    'components/List.tsx',
    "import { Card } from '@/components/Card'\nimport { Notice } from './Notice'\nimport type { Props } from './Orphan'",
  ),
  file('components/Orphan.tsx', 'export const Orphan = () => null'),
  file('components/Card.test.tsx', "import { Card } from './Card'"),
  file('src/mutes/pages.tsx', "import { List } from '@/components/List'"),
  file(
    'src/follows/pages.tsx',
    "import { Notice } from '../../components/Notice'\nimport { Card } from '@/components/Card'",
  ),
  file(
    'src/routes/mutes/index.get.ts',
    "import { Notice } from '@/components/Notice'",
  ),
  file('src/mutes/store.ts', 'export const store = 1'),
]

describe('what counts as a render', () => {
  const graphOf = (text) =>
    buildGraph([
      file('components/Notice.tsx'),
      file('components/Host.tsx', text),
    ])

  it('Given imports of every form, when the graph is built, then runtime ones are children, and type-only ones are not', () => {
    const children = (text) => graphOf(text).components.get('Host').children
    expect(children("import { Notice } from './Notice'")).toEqual(['Notice'])
    expect(children("import Notice from './Notice'")).toEqual(['Notice'])
    expect(children("export { Notice } from './Notice'")).toEqual(['Notice'])
    expect(children("import './Notice'")).toEqual(['Notice'])
    expect(children("import {\n  Notice,\n} from './Notice'")).toEqual([
      'Notice',
    ])
    expect(children("import type { Notice } from './Notice'")).toEqual([])
    expect(children("import { type Notice } from './Notice'")).toEqual([])
    expect(children("import { Notice, type Props } from './Notice'")).toEqual([
      'Notice',
    ])
  })

  it('Given a type declaration right before an import, when the graph is built, then the import is still read', () => {
    const text =
      "export type Props = {}\nimport { Notice } from '@/components/Notice'"
    expect(graphOf(text).components.get('Host').children).toEqual(['Notice'])
  })

  it('Given an import in a comment or a string, when the graph is built, then it is not a child', () => {
    const text = [
      "//import { Notice } from './Notice'",
      "// import { Notice } from './Notice'",
      "/* import { Notice } from './Notice' */",
      'const example = "import { Notice } from \'./Notice\'"',
    ].join('\n')
    expect(graphOf(text).components.get('Host').children).toEqual([])
  })

  it('Given a file whose first statement is use client, even after a comment, then it is a client component, and a later mention is not', () => {
    const client = (text) => graphOf(text).components.get('Host').client
    expect(client("'use client'\nconst a = 1")).toBe(true)
    expect(client('// note\n"use client"\nconst a = 1')).toBe(true)
    expect(client("const a = 1\n'use client'")).toBe(false)
  })
})

describe('componentId, featureOf, componentOf', () => {
  it('Given component paths, when their ids are asked, then a directory index takes the directory name and tests have none', () => {
    expect(componentId('components/Notice.tsx')).toBe('Notice')
    expect(componentId('components/ui/button/index.tsx')).toBe('ui/button')
    expect(componentId('components/Notice.test.tsx')).toBeNull()
    expect(componentId('components/Notice.pure.test.tsx')).toBeNull()
    expect(componentId('components/helper.ts')).toBeNull()
    expect(componentId('src/mutes/pages.tsx')).toBeNull()
  })

  it('Given paths under src/, when the feature is asked, then it is the first directory, or routes/<dir> under src/routes', () => {
    expect(featureOf('src/mutes/pages.tsx')).toBe('mutes')
    expect(featureOf('src/routes/mutes/index.get.ts')).toBe('routes/mutes')
    expect(featureOf('src/worker-config.ts')).toBe('src')
    expect(featureOf('components/Notice.tsx')).toBeNull()
  })

  it('Given the ways to name a component, when each is resolved, then they give the same id, and a non-component gives null', () => {
    const ids = new Set(['Notice', 'ui/button'])
    expect(componentOf('@/components/Notice', 'src/x/a.tsx', ids)).toBe(
      'Notice',
    )
    expect(componentOf('../../components/Notice', 'src/x/a.tsx', ids)).toBe(
      'Notice',
    )
    expect(componentOf('./Notice', 'components/Card.tsx', ids)).toBe('Notice')
    expect(componentOf('./ui/button/index', 'components/Card.tsx', ids)).toBe(
      'ui/button',
    )
    expect(componentOf('@/components/ui/button', 'src/x/a.tsx', ids)).toBe(
      'ui/button',
    )
    expect(componentOf('./other', 'src/x/a.tsx', ids)).toBeNull()
    expect(componentOf('hono', 'src/x/a.tsx', ids)).toBeNull()
  })
})

describe('buildGraph', () => {
  const graph = buildGraph(FILES)

  it('Given components that import each other, when the graph is built, then each knows its children and parents, and a type-only import is no child', () => {
    expect(graph.components.get('Card').children).toEqual([
      'Notice',
      'ui/button',
    ])
    expect(graph.components.get('Notice').parents).toEqual(['Card', 'List'])
    expect(graph.components.get('List').children).toEqual(['Card', 'Notice'])
    expect(graph.components.get('Orphan').parents).toEqual([])
  })

  it('Given files of src/, when the graph is built, then a file that imports a component is an entry of its feature, and others are not', () => {
    expect([...graph.features.keys()]).toEqual([
      'follows',
      'mutes',
      'routes/mutes',
    ])
    expect(graph.features.get('mutes').entries).toEqual([
      { path: 'src/mutes/pages.tsx', components: ['List'] },
    ])
  })

  it('Given a feature, when what it reaches is asked, then the components below its entries are counted once', () => {
    expect([...graph.features.get('mutes').reach].sort()).toEqual([
      'Card',
      'List',
      'Notice',
      'ui/button',
    ])
    expect(graph.reachedBy.get('Notice')).toEqual([
      'follows',
      'mutes',
      'routes/mutes',
    ])
    expect(graph.reachedBy.get('Orphan')).toBeUndefined()
  })

  it('Given a test that imports a component, when the graph is built, then it is listed as its test and is not an entry', () => {
    expect(graph.tests.get('Card')).toEqual(['components/Card.test.tsx'])
    expect(graph.components.get('Card').entries).toEqual([
      'src/follows/pages.tsx',
    ])
  })
})

describe('text', () => {
  const graph = buildGraph(FILES)

  it('Given a feature, when its tree is printed, then each entry heads its components, with client and shared marks', () => {
    expect(treeText(graph, 'mutes')).toBe(
      [
        'src/mutes/pages.tsx',
        '  List',
        '    Card [client] [shared 2]',
        '      Notice [shared 3]',
        '      ui/button [client] [shared 2]',
        '    Notice [shared 3]',
      ].join('\n'),
    )
  })

  it('Given a component that two parents render, when the tree is printed, then its children are printed once and the repeat says above', () => {
    const files = [
      ...FILES,
      file(
        'src/mutes/other-pages.tsx',
        "import { Card } from '@/components/Card'",
      ),
    ]
    const text = treeText(buildGraph(files), 'mutes')
    expect(text.split('\n').slice(0, 4)).toEqual([
      'src/mutes/other-pages.tsx',
      '  Card [client] [shared 2]',
      '    Notice [shared 3]',
      '    ui/button [client] [shared 2]',
    ])
    expect(text).toContain('    Card [client] [shared 2] (above)')
    expect(
      text.split('\n').filter((l) => l.includes('ui/button')),
    ).toHaveLength(1)
  })

  it('Given the graph, when the summary is printed, then each feature has its counts, and components nothing imports are named', () => {
    const text = summaryText(graph)
    expect(text).toMatch(/^feature +entries +components +own +shared\n/)
    expect(text).toMatch(/\nmutes +1 +4 +1 +3\n/)
    expect(text).toContain('3 features, 5 components')
    expect(text).toContain('(tests aside): Orphan')
  })

  it('Given the graph, when the shared components are listed, then the most shared come first', () => {
    const lines = sharedText(graph).split('\n')
    expect(lines[0]).toMatch(/^Notice +3 +follows, mutes, routes\/mutes$/)
    expect(sharedText(buildGraph([file('components/A.tsx')]))).toBe(
      'No component is reached by two features.',
    )
  })

  it('Given a component, when its uses are asked, then parents, importing files by feature, reach and tests are printed', () => {
    expect(usesText(graph, 'Card')).toBe(
      [
        'Card  components/Card.tsx  [client] [shared 2]',
        'rendered by components: List',
        'imported by files under src/:',
        '  follows: src/follows/pages.tsx',
        'reached by 2 features: follows, mutes',
        'tests: components/Card.test.tsx',
      ].join('\n'),
    )
    expect(usesText(graph, 'Orphan')).toContain(
      'imported by files under src/:\n  (none)',
    )
  })
})

describe('findFeature, findComponent', () => {
  const graph = buildGraph(FILES)

  it('Given a part of a name, when a feature is looked up, then the exact name wins, one match is taken, and none or several is an error', () => {
    expect(findFeature(graph, 'mutes')).toBe('mutes')
    expect(findFeature(graph, 'follow')).toBe('follows')
    expect(() => findFeature(graph, 'zzz')).toThrow(/no feature 'zzz'/)
    expect(() => findFeature(graph, 'u')).toThrow(
      /several features match 'u': mutes, routes\/mutes/,
    )
  })

  it('Given an id or its last segment, when a component is looked up, then it is found, and an unknown name is an error', () => {
    expect(findComponent(graph, 'ui/button')).toBe('ui/button')
    expect(findComponent(graph, 'button')).toBe('ui/button')
    expect(() => findComponent(graph, 'Nope')).toThrow(/no component 'Nope'/)
  })
})
