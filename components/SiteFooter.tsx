import { routeOf } from '@/zero/shared'
import { raw } from 'hono/html'
import { footerText, GITHUB_MARK_SVG, REPOSITORY_URL } from '../src/site/footer'
import type { Lang } from '../src/site/i18n'

export function SiteFooter(props: { lang: Lang }) {
  const t = footerText[props.lang]
  return (
    <footer className="site-footer">
      <nav>
        <a href={routeOf('GET /help')}>{t.help}</a>
        <a href={routeOf('GET /terms')}>{t.terms}</a>
        <a href={routeOf('GET /privacy')}>{t.privacy}</a>
        <a href={routeOf('GET /contact')}>{t.contact}</a>
      </nav>
      <a
        className="github-link"
        href={REPOSITORY_URL}
        rel="noopener noreferrer"
        aria-label={t.repository}
      >
        {raw(GITHUB_MARK_SVG)}
      </a>
    </footer>
  )
}
