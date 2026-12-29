import { GLOBE_MARK } from '../src/site/globe-mark'
import { LANG_NAMES, type Lang } from '../src/site/i18n'
import { langChoiceText } from '../src/site/lang-choices'
import { LanguageChoices } from './LanguageChoices'

/**
 * The languages in the menu of who is signed in, under its settings (F03-AC279). They
 * unfold in the menu, below the same globe as in the header of who is not.
 */
export function LanguageRow(props: {
  lang: Lang
  url: URL
  /** Whether the router brings the next page. */
  routed?: boolean
}) {
  const t = langChoiceText[props.lang]
  const name = LANG_NAMES[props.lang]
  return (
    <div
      className="language-row"
      data-language-links=""
      bf-region={props.routed === false ? undefined : 'language-row'}
    >
      <details>
        <summary aria-label={t.current(name)}>
          <svg viewBox="0 0 28 28" aria-hidden="true">
            <path d={GLOBE_MARK} />
          </svg>
          <span>{name}</span>
        </summary>
        <LanguageChoices
          lang={props.lang}
          url={props.url}
          className="language-choices"
        />
      </details>
    </div>
  )
}
