import { describe, expect, it } from 'vitest'
import {
  buildReport,
  classText,
  definedClasses,
  findClass,
  groupOf,
  isMarkup,
  listText,
  onceClasses,
  rawByGroup,
  rawElements,
  rawText,
  summaryText,
  topClasses,
  undefinedClasses,
  unusedClasses,
  unusedText,
  usedClasses,
} from './classes-query.mjs'

const file = (path, text = '') => ({ path, text })

describe('usedClasses', () => {
  it('Given a quoted class and className, when read, then each class is one use', () => {
    const text = `<a class="button-primary wide"/><b className='note'/>`
    expect(usedClasses(text).names).toEqual(['button-primary', 'wide', 'note'])
  })

  it('Given a string in braces or a template, when read, then its classes are used', () => {
    const text = '<a class={\'x y\'}/><a class={`p q`}/><a class={"r"}/>'
    expect(usedClasses(text).names).toEqual(['x', 'y', 'p', 'q', 'r'])
  })

  it('Given a conditional, when read, then both branches count as used', () => {
    const text = "<a class={ok ? 'button-primary' : 'button-secondary'}/>"
    expect(usedClasses(text).names).toEqual([
      'button-primary',
      'button-secondary',
    ])
  })

  it('Given a template that mixes literals and an interpolation, when read, then the literals are used and the half-built class is a prefix', () => {
    const { names, prefixes, dynamic } = usedClasses(
      '<a class={`card tone-${color()} wide`}/>',
    )
    expect(names).toEqual(['card', 'wide'])
    expect(prefixes).toEqual(['tone-'])
    expect(dynamic).toBe(1)
  })

  it('Given a class joined with +, when read, then the literal that ends in a dash is a prefix', () => {
    const { names, prefixes, dynamic } = usedClasses(
      "<a class={'note-chip note-' + (color ?? 'all')}/>",
    )
    expect(names).toEqual(['note-chip'])
    expect(prefixes).toEqual(['note-'])
    expect(dynamic).toBe(2)
  })

  it('Given a value that is only a variable, when read, then it is dynamic and uses nothing', () => {
    expect(usedClasses('<a className={className}/>')).toEqual({
      names: [],
      prefixes: [],
      dynamic: 1,
    })
  })

  it('Given an expression with nested braces and strings that hold braces, when read, then the whole expression is read', () => {
    const text =
      "<a class={cond({ a: 1 }) ? 'one }' : 'two'}/><b class=\"after\"/>"
    expect(usedClasses(text).names).toEqual(['one', 'two', 'after'])
  })

  it('Given HTML in a template string, when read, then an interpolation inside the value is dynamic', () => {
    const { names, dynamic } = usedClasses('`<p class="note ${kind}">`')
    expect(names).toEqual(['note'])
    expect(dynamic).toBe(1)
  })

  it('Given a commented-out class, when read, then it is not used', () => {
    const text =
      '// <a class="gone"/>\n/* <a class="gone-too"/> */\n<a class="kept"/>'
    expect(usedClasses(text).names).toEqual(['kept'])
  })

  it('Given a string that is compared or looked up, when read, then it is not a class', () => {
    const text =
      "<a class={kind === 'text' ? 'a' : 'b'}/><b class={list.includes('x') ? 'c' : 'd'}/><i class={'e' !== kind ? 'f' : 'g'}/>"
    expect(usedClasses(text).names).toEqual(['a', 'b', 'c', 'd', 'f', 'g'])
  })

  it('Given an array that is searched, when read, then its items are not classes, but a joined array is', () => {
    const text =
      "<a class={['draft', 'paused'].includes(state) ? 'hidden' : 'visible'}/><b class={['p', 'q'].join(' ')}/>"
    expect(usedClasses(text).names).toEqual(['hidden', 'visible', 'p', 'q'])
  })

  it('Given an interpolation between spaces, when read, then its literals are classes', () => {
    const text =
      "<a class={`carousel ${held ? 'carousel-held' : ''} wide`}/><b class={`tone-${x ? 'p' : 'q'}`}/>"
    const { names, prefixes } = usedClasses(text)
    expect(names).toEqual(['carousel', 'carousel-held', 'wide'])
    expect(prefixes).toEqual(['tone-'])
  })

  it('Given an interpolation between spaces with no literal, when read, then it is dynamic', () => {
    const { names, dynamic } = usedClasses('<a class={`card ${extra}`}/>')
    expect(names).toEqual(['card'])
    expect(dynamic).toBe(1)
  })

  it('Given a data attribute named like class, when read, then it is not a class attribute', () => {
    expect(usedClasses('<a data-class="example" xclass="y"/>').names).toEqual(
      [],
    )
  })

  it('Given the word class in a plain identifier, when read, then it is not an attribute', () => {
    expect(usedClasses('const subclass=1; const myclass="x"').names).toEqual([])
  })
})

describe('definedClasses', () => {
  it('Given selectors, when read, then each class in them is defined', () => {
    const css = '.a, .b > .c:hover { color: red } a.d::after { x: y }'
    expect([...definedClasses(css, true)].sort()).toEqual(['a', 'b', 'c', 'd'])
  })

  it('Given nested rules, when read, then classes inside @media are defined', () => {
    const css = '@media (min-width: 40.5rem) { .wide { width: 1.5rem } }'
    expect([...definedClasses(css, true)]).toEqual(['wide'])
  })

  it('Given a number, a url and a declaration body, when read, then they are not classes', () => {
    const css = '.a { width: 0.5rem; background: url(img.png) }'
    expect([...definedClasses(css, true)]).toEqual(['a'])
  })

  it('Given a template string with an interpolation, when read, then the interpolation is ignored', () => {
    const css = '.a-${n} { x: 1 }\n.b { y: ${v} }'
    expect([...definedClasses(css, true)]).toEqual(['a-', 'b'])
  })

  it('Given a method call in a style file, when read, then it is not a class', () => {
    const css = 'const s = names.map(f).join(" ")\n.real { x: 1 }'
    expect([...definedClasses(css, true)]).toEqual(['real'])
  })

  it('Given a .ts style file with JavaScript around its template, when read, then only the template is scanned', () => {
    const source =
      'export const x = (community) => {\n  if (community.name) {\n    return `.card .title { a: b }`\n  }\n}'
    expect([...definedClasses(source)].sort()).toEqual(['card', 'title'])
  })

  it('Given a .ts file with no template string, when read, then none of its JavaScript is a class', () => {
    expect([...definedClasses('if (community.name) { return 1 }')]).toEqual([])
  })

  it('Given a camel-case name and an attribute value, when read, then neither is a class', () => {
    const css = '.fooBar { a: b } [href$=".pdf"] { a: b } .ok { a: b }'
    expect([...definedClasses(css, true)]).toEqual(['ok'])
  })

  it('Given a comment with a selector, when read, then it is not defined', () => {
    expect([...definedClasses('/* .old { } */ .new { }', true)]).toEqual([
      'new',
    ])
  })

  it('Given an upper-case name, when read, then it is not a class', () => {
    expect([...definedClasses('x.COLORS { y: 1 }', true)]).toEqual([])
  })
})

describe('rawElements', () => {
  it('Given raw form elements, when counted, then each tag has its number', () => {
    const text =
      '<form><input/><input type="x"/><button>a</button><select></select></form>'
    expect(rawElements(text)).toEqual({
      form: 1,
      input: 2,
      button: 1,
      select: 1,
    })
  })

  it('Given a component or a longer tag name, when counted, then it is not a raw element', () => {
    expect(rawElements('<Button/><buttons/><formal/><inputs/>')).toEqual({})
  })

  it('Given a tag in a comment, when counted, then it is skipped', () => {
    const text = '// the <button> here\n/* <form> */\n<textarea/>'
    expect(rawElements(text)).toEqual({ textarea: 1 })
  })
})

describe('files', () => {
  it('Given paths, when asked, then tests and generated types are not markup', () => {
    expect(isMarkup('src/a/page.tsx')).toBe(true)
    expect(isMarkup('components/Card.tsx')).toBe(true)
    expect(isMarkup('src/a/page.test.tsx')).toBe(false)
    expect(isMarkup('src/share/test-viewer-stream.ts')).toBe(false)
    expect(isMarkup('src/a/types.d.ts')).toBe(false)
    expect(isMarkup('scripts/a.mjs')).toBe(false)
    expect(isMarkup('src/a/style.css')).toBe(false)
  })

  it('Given paths, when grouped, then registry parts, components and features are apart', () => {
    expect(groupOf('components/ui/button/index.tsx')).toBe('components/ui')
    expect(groupOf('components/Card.tsx')).toBe('components')
    expect(groupOf('src/mutes/page.tsx')).toBe('mutes')
    expect(groupOf('src/routes/mutes/index.get.ts')).toBe('routes/mutes')
  })
})

const MARKUP = [
  file(
    'src/a/page.tsx',
    '<a class="button-primary lone"/><b class="button-primary"/><input/><button/>',
  ),
  file(
    'components/Card.tsx',
    '<a class={`tone-${c} button-primary`}/><button/><form/>',
  ),
  file('components/ui/button/index.tsx', '<button class="ui-button"/>'),
  file('src/a/page.test.tsx', '<button/>'),
].filter((entry) => isMarkup(entry.path))
const STYLES = [
  file(
    'src/site/page-style.ts',
    'export const s = `.button-primary { a: b } .tone-red { a: b } .unused { a: b }`',
  ),
  file(
    'src/auth/login.css',
    '.login .button-primary:disabled { a: b } .ui-button { a: b }',
  ),
]
const REPORT = buildReport(MARKUP, STYLES)

describe('buildReport', () => {
  it('Given markup and styles, when built, then uses and files are counted per class', () => {
    expect(REPORT.classes.get('button-primary')).toEqual({
      uses: 3,
      files: new Map([
        ['src/a/page.tsx', 2],
        ['components/Card.tsx', 1],
      ]),
    })
  })

  it('Given a class styled in two sources, when built, then both are listed', () => {
    expect(REPORT.defined.get('button-primary')).toEqual([
      'src/site/page-style.ts',
      'src/auth/login.css',
    ])
  })

  it('Given markup, when built, then raw elements are counted per file and tests are left to the caller', () => {
    expect([...REPORT.raw.keys()]).toEqual([
      'src/a/page.tsx',
      'components/Card.tsx',
      'components/ui/button/index.tsx',
    ])
    expect(REPORT.dynamic).toBe(1)
  })

  it('Given the report, when matched against the styles, then undefined, unused and once are found', () => {
    expect(undefinedClasses(REPORT)).toEqual(['lone'])
    expect(unusedClasses(REPORT)).toEqual(['login', 'unused'])
    expect(onceClasses(REPORT)).toEqual(['lone', 'ui-button'])
  })

  it('Given a prefix built at run time, when unused classes are listed, then a class under the prefix is not unused', () => {
    expect(unusedClasses(REPORT)).not.toContain('tone-red')
  })

  it('Given a short prefix built at run time, when unused classes are listed, then a class under it is not unused', () => {
    const report = buildReport(
      [file('src/a/p.tsx', "<a class={'x-' + size}/><b class={`card${n}`}/>")],
      [file('s.css', '.x-small { a: b } .card-wide { a: b } .card { a: b }')],
    )
    expect(unusedClasses(report)).toEqual(['card', 'card-wide'])
  })

  it('Given the report, when the most used are asked, then they come most used first', () => {
    expect(topClasses(REPORT, 2)).toEqual(['button-primary', 'lone'])
  })

  it('Given raw elements in features, when grouped, then each part has its own counts', () => {
    expect([...rawByGroup(REPORT)]).toEqual([
      ['a', { input: 1, button: 1 }],
      ['components', { button: 1, form: 1 }],
      ['components/ui', { button: 1 }],
    ])
  })
})

describe('text', () => {
  it('Given the report, when summarised, then the totals and the table of raw elements are shown', () => {
    const text = summaryText(REPORT)
    expect(text).toContain('used 3 (once 2)')
    expect(text).toContain('undefined 1, unused 2')
    expect(text).toMatch(/components\/ui\s+1\s+0\s+0\s+0\s+0/)
    expect(text).toMatch(/total\s+3\s+1\s+0\s+0\s+1/)
  })

  it('Given a class, when shown, then its uses and its sources are listed', () => {
    const text = classText(REPORT, 'button-primary')
    expect(text).toContain('used 3 times in 2 files')
    expect(text).toContain(
      'defined in src/site/page-style.ts, src/auth/login.css',
    )
    expect(text).toContain('  src/a/page.tsx: 2')
    expect(classText(REPORT, 'lone')).toContain('defined nowhere')
  })

  it('Given a list of classes, when shown, then it has a title, the number and the first file', () => {
    expect(listText(REPORT, ['lone'], 'used but not defined')).toContain(
      'used but not defined (1)',
    )
    expect(listText(REPORT, ['unused'], 'defined but not used')).toContain(
      'src/site/page-style.ts',
    )
    expect(listText(REPORT, [], 'used once')).toBe('used once: none')
  })

  it('Given an unused class that a part names through a variable, when the unused are shown, then it is told apart from those that nothing names, with the file that speaks of a class first', () => {
    const text = unusedText(
      buildReport(
        [
          file('src/a/kinds.ts', "const kind = 'none'\nreturn 'empty'"),
          file(
            'src/b/Note.tsx',
            "const className = 'empty'\n<p className={className}/>",
          ),
          file('src/c/x.ts', "'is not old-look' // 'gone'"),
          file('src/c/Row.tsx', '<p className="note">{t.outside}</p>'),
          file('src/c/Tall.tsx', 'const className = `row\n  tall\n`'),
        ],
        [
          file(
            's.css',
            '.empty, .old, .gone, .open, .none-left, .outside, .tall { a: b }',
          ),
        ],
        [file('public/share.js', "box.querySelector('.big, .open:not(.x)')")],
      ),
    )
    const [nowhere, named] = text.split('\n\n')
    expect(nowhere).toContain('named nowhere (4)')
    expect(nowhere).toMatch(/^gone .*\n^none-left .*\n^old .*\n^outside /m)
    expect(named).toContain('(3)')
    expect(named).toMatch(/^tall\s+1\s+src\/c\/Tall\.tsx$/m)
    expect(named).toMatch(/^empty\s+2\s+src\/b\/Note\.tsx$/m)
    expect(named).toMatch(/^open\s+1\s+public\/share\.js$/m)
  })

  it('Given raw elements, when listed by tag, then files come most first with the total', () => {
    expect(rawText(REPORT, 'button')).toMatch(/^raw <button>: 3 in 3 files/)
    expect(rawText(REPORT, 'select')).toBe('no raw <select>')
    expect(rawText(REPORT)).toMatch(/^raw elements: 5 in 3 files/)
  })

  it('Given a word, when a class is found, then an exact name wins and a part of a name must be unique', () => {
    expect(findClass(REPORT, '.lone')).toBe('lone')
    expect(findClass(REPORT, 'unus')).toBe('unused')
    expect(() => findClass(REPORT, 'nothing')).toThrow('no class named')
    expect(() => findClass(REPORT, 'button')).toThrow('matches 2 classes')
  })
})
