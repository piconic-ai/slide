/** @jsxImportSource hono/jsx */
import { routeOf } from '@/zero/shared'
import { messages, type Lang } from './i18n'
import { MARK_BOX, MARK_PATH } from './logo'

const text = messages({
  ja: { top: 'トップページへ' },
  en: { top: 'Go to the top page' },
})

/**
 * The page of an address that leads nowhere (F03-AC261): the mark as a poster, and
 * what is wrong on the sheet between its discs, the slide that nobody drew.
 */
export const deadEnd = (
  page: Readonly<{ title: string; note?: string }>,
  lang: Lang,
  way: Readonly<{ href: string; name: string }> = {
    href: routeOf('GET /'),
    name: text[lang].top,
  },
) => (
  <div class="dead-end">
    <div class="dead-end-mark">
      <svg viewBox={MARK_BOX} aria-hidden="true">
        <path d={MARK_PATH} />
      </svg>
      <div class="dead-end-sheet">
        <h1>{page.title}</h1>
        {page.note && <p>{page.note}</p>}
        <a class="button-primary" href={way.href}>
          {way.name}
        </a>
      </div>
    </div>
  </div>
)
