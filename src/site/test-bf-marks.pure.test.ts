import { expect, test } from 'vitest'
import { withoutBfMarks, withoutClientData } from './test-bf-marks'

test.each([
  [
    'a menu with marked elements',
    '<details class="more-menu" data-menu="" bf-s="MoreMenu_ab12cd"><summary aria-label="More" bf="s0">',
    '<details class="more-menu" data-menu=""><summary aria-label="More">',
  ],
  [
    'a condition before the cover attributes',
    '<img bf-c="s2" data-cover="" src="/a"/>',
    '<img data-cover="" src="/a"/>',
  ],
  [
    'a final slot on a self-closing image',
    '<img alt="" bf="s1"/>',
    '<img alt=""/>',
  ],
  ['a scope as the only attribute', '<li bf-s="A_1">', '<li>'],
  [
    'nested keyed rows',
    '<li data-key="bob" class="row" data-key-1="x" data-key-12="">',
    '<li class="row">',
  ],
  [
    'a marked handle',
    '<a href="/@bob" bf="s3"><!--bf:s4-->@bob<!--/--></a>',
    '<a href="/@bob">@bob</a>',
  ],
  [
    'loop boundaries and a row',
    '<!--bf-loop:l0--><!--bf-loop-i:bob-->bob<!--bf-/loop:l0-->',
    'bob',
  ],
  ['an empty condition', '<!--bf-cond-start:s2--><!--bf-cond-end:s2-->', ''],
  [
    'a fragment scope',
    '<!--bf-scope:ProbeFrag_4my5vr--><p>x</p><!--bf-/scope:ProbeFrag_4my5vr-->',
    '<p>x</p>',
  ],
  ['an unfamiliar bf comment', '<!--bf-custom-->x', 'x'],
  [
    'a nested client cover',
    '<li bf-s="ProbeCard_nl632l" bf="s6"><!--bf-cond-start:s0--><a class="card-cover" bf-s="CompactSlideCover_jsjhda" bf-r="" bf-p="{&quot;a&quot;:1}" bf="s4">',
    '<li><a class="card-cover" bf-r="" bf-p="{&quot;a&quot;:1}">',
  ],
])(
  'Given %s, When marks are removed, Then only the expected HTML remains',
  (_, html, expected) => {
    expect(withoutBfMarks(html)).toBe(expected)
  },
)

test.each([
  '',
  '<main bf-region="page" data-keyboard="x" data-key-name="x">',
  '<img data-cover="" src="/a"/>',
  '<!-- Octicons --><!-- <i bf="s0"> --><!-- bf -->',
  '<p> bf="s0" </p>',
  '<a title="x bf y" href="/">',
  '<a title="say bf-s=&quot;1&quot;">',
  `<a title='a > b & c < d bf="s0" <!--bf:s1-->'>`,
])(
  'Given %j, When marks are removed, Then the input is preserved verbatim',
  (html) => {
    expect(withoutBfMarks(html)).toBe(html)
  },
)

test('Given normalized HTML, When marks are removed again, Then the result is identical', () => {
  const once = withoutBfMarks('<li data-key="bob"><!--bf:s1-->bob<!--/--></li>')
  expect(withoutBfMarks(once)).toBe(once)
})

test.each([
  [
    'encoded props',
    '<img bf-s="FaceImage_a" bf-p="{&quot;src&quot;:&quot;/face&quot;}"/>',
    '<img/>',
  ],
  ['an empty root mark', '<img bf-r="" alt=""/>', '<img alt=""/>'],
  [
    'ordinary markup',
    '<span bf-region="page">A</span>',
    '<span bf-region="page">A</span>',
  ],
  ['text containing bf-p=', '<p> bf-p="value" </p>', '<p> bf-p="value" </p>'],
])(
  'Given %s, When client data is removed, Then the expected markup remains',
  (_, html, expected) => {
    expect(withoutClientData(html)).toBe(expected)
  },
)
