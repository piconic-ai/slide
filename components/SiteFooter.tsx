import { raw } from 'hono/html'
import {
  footerText,
  GITHUB_MARK_SVG,
  langChoices,
  REPOSITORY_URL,
} from '../src/site/footer'
import type { Lang } from '../src/site/i18n'
import { FooterLanguageChoice } from './FooterLanguageChoice'

export function SiteFooter(props: { lang: Lang; url: URL; routed?: boolean }) {
  const t = footerText[props.lang]
  const region = props.routed === false ? undefined : 'language'
  const choices = langChoices(props.lang, props.url)
  return (
    <footer className="site-footer">
      <nav>
        <a href="/help">{t.help}</a>
        <a href="/terms">{t.terms}</a>
        <a href="/privacy">{t.privacy}</a>
        <a href="/contact">{t.contact}</a>
        <a
          className="github-link"
          href={REPOSITORY_URL}
          rel="noopener noreferrer"
          aria-label={t.repository}
        >
          {raw(GITHUB_MARK_SVG)}
        </a>
      </nav>
      <p
        role="group"
        aria-label={t.language}
        data-language-links=""
        bf-region={region}
      >
        {choices.map((choice, index) => (
          <FooterLanguageChoice
            key={choice.lang}
            lang={choice.lang}
            name={choice.name}
            current={choice.current}
            href={choice.href}
            first={index === 0}
          />
        ))}
      </p>
    </footer>
  )
}
