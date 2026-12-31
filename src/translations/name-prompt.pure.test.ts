import { expect, test } from 'vitest'
import { nameMessages, parseName } from './name-prompt'

test.each([
  ['しもきたの会', 'しもきたの会', []],
  ['しもきた LT ナイト #12', 'しもきた LT ナイト #12', ['LT', '#12']],
  [
    'Kansuugata Matsuri 2026 前夜祭',
    'Kansuugata Matsuri 2026 前夜祭',
    ['Kansuugata Matsuri 2026'],
  ],
  // As wide as Japanese letters, they are the same letters.
  ['第３回 ＨＴＭＬ＆ＣＳＳ の会', '第3回 HTML&CSS の会', ['3', 'HTML&CSS']],
  ['川べり.pm、C++ の夜(仮)', '川べり.pm、C++ の夜(仮)', ['.pm、C++']],
  ['(夜) .NET の会', '(夜) .NET の会', ['.NET']],
  ['서울 と東京 2027', '서울 と東京 2027', ['2027']],
])(
  'F50-AC306: Given the name %s, When it is asked for, Then the model is given %s, and told that %j is finished',
  (name, plain, keep) => {
    const [, user] = nameMessages(name)
    expect(JSON.parse(user.content)).toEqual({ name: plain, keep })
  },
)

test.each([
  ['["Shimokita LT Night"]', 'Shimokita LT Night'],
  ['  ["  Shimokita LT Night "]\n', 'Shimokita LT Night'],
  // Of no use to a reader who cannot read it, or no answer to what was asked.
  ['["しもきた LT Night"]', null],
  ['["Shimokita\\nLT Night"]', null],
  ['[""]', null],
  [JSON.stringify(['LT ' + 'x'.repeat(298)]), null],
  ['["Shimokita LT Night", "Another"]', null],
  ['[]', null],
  ['["Shimokita', null],
  ['{"name": "Shimokita LT Night"}', null],
  ['Shimokita LT Night', null],
  // Signs that only Japanese has.
  ['["Shimokita、LT Night。"]', 'Shimokita, LT Night.'],
  // What belongs to the word before it, and what does not.
  ['["LT Night .pm"]', 'LT Night.pm'],
  ['["LT Night .NET"]', 'LT Night .NET'],
])(
  'F50-AC306: Given the answer %s, When it is read, Then the name is %s',
  (answer, written) => {
    expect(parseName(answer, 'しもきた LT ナイト')).toBe(written)
  },
)

test.each([
  ['しもきた LT ナイト #12', 'Shimokita LT Night #12', true],
  ['しもきた LT ナイト #12', 'Shimokita Night #12', false],
  ['しもきた LT ナイト #12', 'Shimokita LT Night #13', false],
  ['しもきた LT ナイト #12', 'Shimokita LT Night #120', false],
  ['第３回 ＨＴＭＬ の会', 'HTML Meetup #3', true],
  ['第三回 HTML の会', 'HTML Meetup #3', true],
  ['Go 勉強会', 'Golang Study Group', false],
  ['C# 勉強会', 'C Study Group', false],
  ['C# 勉強会', 'C# Study Group', true],
  ['しもきた LT #12', 'Shimokita LT 12', false],
  ['Shimokita LT Night 春の陣', 'Shimokita Night LT Spring Camp', false],
  // The number is there, but at another place and as a part of another.
  ['東京 #12 十二周年', 'Tokyo #120 12th Anniversary', false],
  ['東京 #12 十二周年', 'Tokyo #12 12th Anniversary', true],
  ['第12回の会', '12th Club', true],
  ['夜の C++ 会', 'Night C Club', false],
  ['夜の C++ 会', 'C++ Night Club', true],
  ['川べり.pm 3', 'Kawaberi pm 3', false],
  ['関数型まつり2027', 'Kansuugata Matsuri', false],
])(
  'F50-AC306: Given %s, which is written as %s, When it is read, Then that it is kept is %s: numbers and words in Latin letters stay as they are',
  (name, written, isKept) => {
    expect(parseName(JSON.stringify([written]), name)).toBe(
      isKept ? written : null,
    )
  },
)

test.each([
  [
    'Shimokita LT Night 春の陣',
    'Shimokita Lt night Spring',
    'Shimokita LT Night Spring',
  ],
  // Not where the same letters are a part of another word.
  ['関西 AI 勉強会', 'Kansai ai Study Group', 'Kansai AI Study Group'],
  ['夜のLT#12', 'Night lt #12', 'Night LT#12'],
  ['夜の HTML、CSS の会', 'Night html, css Club', 'Night HTML, CSS Club'],
])(
  'F50-AC306: Given %s, written as %s, When it is read, Then what was finished is as it was: %s',
  (name, written, expected) => {
    expect(parseName(JSON.stringify([written]), name)).toBe(expected)
  },
)

test('F50-AC306: Given names with every sign of the keyboard between, before and after what is finished, When the answer has them as they are, Then it is kept', () => {
  const signs = Array.from({ length: 95 }, (_, n) =>
    String.fromCharCode(32 + n),
  )
  for (const sign of signs.filter((one) => /[^a-z\d]/i.test(one)))
    for (const [name, written] of [
      [`Wi${sign}Fi 勉強会`, `Wi${sign}Fi Study Group`],
      [`夜の${sign}HTML`, `Night ${sign}HTML`],
      [`HTML${sign}の夜`, `HTML${sign} Night`],
    ] as const)
      expect(parseName(JSON.stringify([written]), name), name).not.toBeNull()
})
