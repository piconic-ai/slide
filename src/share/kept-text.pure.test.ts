import { describe, expect, it } from 'vitest'
import { pageHashOf } from '../translations/page-key'
import type { StoredTranslation } from '../translations/store'
import { comesTranslated, keptText } from './kept-text'

const caps = { maxSentences: 1, maxSentenceChars: 20, maxTotalChars: 30 }
const original = '星の地図'
const translated = { kind: 'translated', texts: ['Star map'] } as const

async function saved(text: string, answer: StoredTranslation) {
  return {
    target: 'en' as const,
    caps,
    kept: new Map([[await pageHashOf([text]), answer]]),
  }
}

describe('F50-AC285', () => {
  it('Given a saved translation, When the title matches, Then show the translation', async () => {
    const options = await saved(original, translated)
    expect(await keptText(original, options)).toEqual({
      kind: 'translated',
      text: 'Star map',
    })
  })

  it('Given no saved translations, When the title is requested, Then return null', async () => {
    const options = {
      target: 'en' as const,
      caps,
      kept: new Map<string, StoredTranslation>(),
    }
    expect(await keptText(original, options)).toBeNull()
  })

  it('Given only another saved sentence, When the description is missing, Then return null', async () => {
    const options = await saved(original, translated)
    expect(await keptText('冬の星座', options)).toBeNull()
  })

  it('Given a saved untranslatable result, When the title matches, Then keep the original', async () => {
    const options = await saved(original, { kind: 'untranslatable' })
    expect(await keptText(original, options)).toEqual({ kind: 'original' })
  })

  it.each([{ texts: [''] }, { texts: ['   '] }, { texts: ['Star', 'map'] }])(
    'Given saved texts $texts, When no single nonblank translation exists, Then return null',
    async ({ texts }) => {
      const options = await saved(original, { kind: 'translated', texts })
      expect(await keptText(original, options)).toBeNull()
    },
  )

  it.each(['トヨタ', ' トヨタ '])(
    'Given a saved translation %j that says the same as the original, When the title matches, Then keep the original, with nothing to turn between',
    async (same) => {
      const options = await saved('トヨタ', {
        kind: 'translated',
        texts: [same],
      })
      expect(await keptText('トヨタ', options)).toEqual({ kind: 'original' })
    },
  )

  it('Given a saved answer, When the text is in the reader’s language, Then return null', async () => {
    const options = await saved('Star map', translated)
    expect(await keptText('Star map', options)).toBeNull()
  })

  it('Given a saved answer, When the text exceeds the sentence limit, Then return null', async () => {
    const long = '星'.repeat(caps.maxSentenceChars + 1)
    const options = await saved(long, translated)
    expect(await keptText(long, options)).toBeNull()
  })

  it('Given a saved answer, When only surrounding whitespace differs, Then reuse the translation', async () => {
    const options = await saved(original, translated)
    expect(await keptText(`  ${original}  `, options)).toEqual({
      kind: 'translated',
      text: 'Star map',
    })
  })
})

describe('F50-AC285', () => {
  const read = { kind: 'translated', text: 'Star map' } as const
  const own = { kind: 'original' } as const
  it.each([
    [undefined, false],
    [{ title: null, description: null }, false],
    [{ title: own, description: null }, false],
    [{ title: own, description: read }, true],
    [{ title: read, description: null }, true],
  ])(
    'Given what was kept as %j, When the page is drawn, Then it is marked as a translation: %s',
    (kept, isMarked) => {
      expect(comesTranslated(kept)).toBe(isMarked)
    },
  )
})
