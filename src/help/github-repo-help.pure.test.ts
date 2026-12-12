import { expect, test } from 'vitest'
import { findArticle } from './catalog'
import { HELP_CATALOG } from './default-catalog'
import { helpNumbers } from './numbers'

test.each([
  [
    'ja',
    'https://github.com/オーナー名/リポジトリ名',
    'リポジトリの下のページ',
  ],
  ['en', 'https://github.com/owner/repository', 'Pages under the repository'],
] as const)(
  'F30-AC96: Given the link-rules article in %s, When it is rendered, Then it shows the repository’s form and that pages under it gather nothing',
  async (lang, form, exclusion) => {
    const entry = findArticle(HELP_CATALOG, 'community', 'link-rules')
    if (!entry) throw new Error('no article community/link-rules')
    const article = entry.article[lang]
    const n = helpNumbers()
    const text = String(await article.body(n)).replace(/\s+/g, ' ')
    expect(text).toContain(form)
    expect(text).toContain(exclusion)
  },
)
