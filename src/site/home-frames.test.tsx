import { expect, test } from 'vitest'
import { HomeDropFrame } from './home-drop-frame'
import { japaneseOutside } from './test-japanese'

test.each([
  ['ja', 'スライドをここにドロップ', 'ファイルを選ぶ'],
  ['en', 'Drop your slides here', 'Choose a file'],
] as const)(
  'Given the top page in %s, When the place to drop slides is drawn, Then it has a real file input, a button that stays disabled until the script enables it, and loads that script',
  (lang, title, choose) => {
    const frame = String(<HomeDropFrame lang={lang} />)
    const markup = frame.replace(/<!--[^>]*-->/g, '')
    expect(markup).toContain('data-drop-zone="new"')
    expect(markup).toMatch(
      new RegExp(`<h1[^>]*data-drop-title[^>]*>${title}</h1>`),
    )
    expect(markup).toMatch(
      new RegExp(
        `<button[^>]*data-drop-choose[^>]*disabled[^>]*>${choose}</button>`,
      ),
    )
    expect(markup).toMatch(
      new RegExp(
        `<input type="file"[^>]*accept="\\.html,\\.htm,\\.zip,text/html,application/zip"[^>]*aria-label="${choose}"[^>]*hidden`,
      ),
    )
    expect(markup).toMatch(/bf-s="DropZone_/)
    if (lang === 'en') expect(japaneseOutside(frame)).toEqual([])
  },
)
