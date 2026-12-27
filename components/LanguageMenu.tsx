import { LANG_NAMES, type Lang } from '../src/site/i18n'
import { langChoices, langChoiceText } from '../src/site/lang-choices'

/**
 * The way to the page in another language (F03-AC250, F03-AC251): a globe, which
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
            <path d="M4 14h20M14 4c-6 6-6 14 0 20 6-6 6-14 0-20M24 14a10 10 0 1 1-20 0 10 10 0 0 1 20 0" />
          </svg>
          <span>{name}</span>
        </summary>
        <ul className="menu-items" aria-label={t.choices}>
          {langChoices(props.lang, props.url).map((choice) => (
            <li key={choice.lang}>
              {choice.current ? (
                <span lang={choice.lang} aria-current="true">
                  {choice.name}
                </span>
              ) : (
                <a href={choice.href} lang={choice.lang} hreflang={choice.lang}>
                  {choice.name}
                </a>
              )}
            </li>
          ))}
        </ul>
      </details>
    </div>
  )
}
