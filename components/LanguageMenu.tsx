import { GLOBE_MARK } from '../src/site/globe-mark'
import { LANG_NAMES, type Lang } from '../src/site/i18n'
import { langChoiceText } from '../src/site/lang-choices'
import { LanguageChoices } from './LanguageChoices'

/**
 * The way to the page in another language (F03-AC280, F03-AC251): a globe, which
 * needs no language to be understood, and each language by the name its own readers
 * have for it. It opens without scripts, and the router brings its links along with
 * every page.
 */
export function LanguageMenu(props: {
  lang: Lang
  url: URL
  /** Whether the router brings the next page. */
  routed?: boolean
}) {
  const t = langChoiceText[props.lang]
  const name = LANG_NAMES[props.lang]
  return (
    <div
      className="language"
      data-language-links=""
      bf-region={props.routed === false ? undefined : 'language'}
    >
      <details className="menu" data-menu="">
        <summary aria-label={t.current(name)}>
          <svg viewBox="0 0 28 28" aria-hidden="true">
            <path d={GLOBE_MARK} />
          </svg>
          <span>{name}</span>
        </summary>
        <LanguageChoices
          lang={props.lang}
          url={props.url}
          className="menu-items"
        />
      </details>
    </div>
  )
}
